"""Demo scenario 1: project A00141 from NEW to ARCHIVED, every step timestamped, progress numbers."""
import io
from datetime import date, timedelta

from PIL import Image

from conftest import login

PROGRESS_SEEN = []


def next_weekday(d: date) -> date:
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d


def png_bytes():
    buf = io.BytesIO()
    Image.new("RGB", (40, 30), (200, 200, 200)).save(buf, "PNG")
    return buf.getvalue()


def pick_cart(client, h, project_id):
    q = client.get("/api/warehouse/queue", headers=h).json()
    cart = next(c for c in q["open"] if c["project_id"] == project_id)
    for ln in cart["lines"]:
        assert client.post(f"/api/warehouse/carts/{cart['cart_id']}/light", json={"line_id": ln["id"]}, headers=h).status_code == 200
        r = client.post(f"/api/warehouse/carts/{cart['cart_id']}/scan", headers=h,
                        json={"line_id": ln["id"], "qr": f"SKU|{ln['sku']}", "qty": ln["qty_needed"]})
        assert r.status_code == 200, r.text
    r = client.post(f"/api/warehouse/carts/{cart['cart_id']}/approve", headers=h)
    assert r.status_code == 200, r.text
    return cart


def state(client, pm, pid):
    p = client.get(f"/api/projects/{pid}", headers=pm).json()
    PROGRESS_SEEN.append((p["state"], p["progress_pct"]))
    return p


def test_full_happy_path(client):
    pm = login(client, "E01")
    launch = next_weekday(date.today() + timedelta(days=5))
    r = client.post("/api/projects", headers=pm, json={
        "client_name": "Test Client Sakiet", "town": "Sakiet Ezzit", "lat": 34.801, "lon": 10.762,
        "payment_pct": 50, "template_id": "T3.6", "requested_date": str(launch), "launch_date": str(launch),
        "steg_status": "approved", "contract_value_tnd": 9800})
    assert r.status_code == 201, r.text
    pid = r.json()["project_id"]
    assert pid == "A00141"
    assert r.json()["compat"]["ok"]
    assert state(client, pm, pid)["state"] == "DATE_PROPOSED"

    for action, expected, pct in (("accept", "ACCEPTED", 10), ("request_stock", "STOCK_REQUESTED", 15)):
        r = client.post(f"/api/projects/{pid}/actions/{action}", headers=pm, json={})
        assert r.status_code == 200, r.text
        assert (r.json()["state"], r.json()["progress_pct"]) == (expected, pct)

    stock_before = {i["sku"]: i["stock_qty"] for i in client.get("/api/warehouse/items", headers=login(client, "E02")).json()}
    pick_cart(client, login(client, "E02"), pid)
    assert state(client, pm, pid)["progress_pct"] == 25
    stock_after = {i["sku"]: i["stock_qty"] for i in client.get("/api/warehouse/items", headers=login(client, "E02")).json()}
    assert stock_after["PV-450"] == stock_before["PV-450"] - 8
    pick_cart(client, login(client, "E03"), pid)
    p = state(client, pm, pid)
    assert (p["state"], p["progress_pct"]) == ("MERGED", 55) and p["box_color"]

    r = client.post("/api/dispatch/propose", headers=pm, json={"day": str(launch), "project_ids": [pid]})
    assert r.status_code == 200, r.text
    plan = r.json()
    assert plan["assignments"], plan
    r = client.post(f"/api/dispatch/{pid}/approve", headers=pm)
    assert r.status_code == 200, r.text
    p = state(client, pm, pid)
    assert p["progress_pct"] == 70
    dsp = p["dispatches"][0]
    driver = next(c["employee_id"] for c in dsp["crew"] if c["is_driver"])
    crew_h = login(client, driver)

    # Virtual gate: crew cards, truck tag, kit tag -> LOADED
    tags = {t["ref"]: t["uid"] for t in client.get("/api/gate/tags", headers=crew_h).json()}
    for ref in [c["employee_id"] for c in dsp["crew"]] + [dsp["vehicle_id"]]:
        assert client.post("/api/gate/scan", json={"uid": tags[ref]}, headers=crew_h).json()["result"] == "pending"
    r = client.post("/api/gate/scan", json={"uid": tags[pid]}, headers=crew_h).json()
    assert r["result"] == "ok", r
    assert state(client, pm, pid)["progress_pct"] == 85

    did = dsp["id"]
    assert client.post("/api/crew/consent", json={"gps": True}, headers=crew_h).status_code == 200
    assert client.post(f"/api/crew/missions/{did}/depart", headers=crew_h).status_code == 200
    r = client.post(f"/api/crew/missions/{did}/arrive", json={"lat": 34.8011, "lon": 10.7621}, headers=crew_h)
    assert r.status_code == 200, r.text
    assert r.json()["state"] == "ON_SITE"
    up = lambda kind: client.post(f"/api/crew/missions/{did}/photo", headers=crew_h, data={"kind": kind},  # noqa: E731
                                  files={"file": ("x.png", png_bytes(), "image/png")})
    assert up("before").status_code == 200
    assert client.post(f"/api/crew/missions/{did}/timer/start", headers=crew_h).status_code == 409  # delivery first
    m = client.post(f"/api/crew/missions/{did}/delivery", headers=crew_h, json={"received_by": "Client on site"}).json()
    assert m["delivery"]["number"].startswith("BL-") and m["delivery"]["received_by"] == "Client on site"
    assert client.get(f"/api/delivery-notes/{m['delivery']['number']}", headers=login(client, "E03")).json()["client_name"] is None  # warehouse: no client data
    assert client.post(f"/api/crew/missions/{did}/timer/start", headers=crew_h).status_code == 200
    assert up("after").status_code == 200
    assert client.post(f"/api/crew/missions/{did}/timer/stop", headers=crew_h).status_code == 200
    assert client.post(f"/api/crew/missions/{did}/finish", headers=crew_h).status_code == 409  # tests first
    good = {"dc_voltage_v": 380, "insulation_mohm": 25, "earth_ohm": 12,
            "checks": {"polarity": True, "earthing": True, "labels": True, "inverter_on": True}}
    r = client.post(f"/api/crew/missions/{did}/tests", headers=crew_h, json={**good, "insulation_mohm": 0.4})
    assert r.status_code == 200 and not r.json()["tests"]["ok"] and "Insulation" in r.json()["tests"]["reasons"][0]
    assert client.post(f"/api/crew/missions/{did}/finish", headers=crew_h).status_code == 409  # failed test blocks
    r = client.post(f"/api/crew/missions/{did}/tests", headers=crew_h, json=good)
    assert r.json()["tests"]["ok"]
    r = client.post(f"/api/crew/missions/{did}/finish", headers=crew_h)
    assert r.status_code == 200, r.text
    assert state(client, pm, pid)["progress_pct"] == 95

    # STEG reception and meter before the final check
    r = client.post(f"/api/projects/{pid}/actions/final_check", headers=pm, json={"remaining_payment_received": True})
    assert r.status_code == 409 and "meter" in r.text
    nxt = client.get(f"/api/projects/{pid}/admin-file", headers=pm).json()["next"]
    assert nxt == "reception_requested"
    for step in ("reception_requested", "reception_passed", "meter_installed"):
        assert client.post(f"/api/projects/{pid}/admin-file/{step}", headers=pm, json={}).status_code == 200

    r = client.post(f"/api/projects/{pid}/actions/final_check", headers=pm, json={})
    assert r.status_code == 409 and "outstanding" in r.text  # balance not validated yet
    bal = client.get(f"/api/projects/{pid}", headers=pm).json()["contract_value_tnd"] / 2
    pay = client.post("/api/finance/payments", headers=pm, json={"project_id": pid, "amount_tnd": bal, "kind": "balance", "method": "transfer"}).json()
    assert client.post(f"/api/finance/payments/{pay['id']}/validate", headers=pm).status_code == 403  # finance only
    assert client.post(f"/api/finance/payments/{pay['id']}/validate", headers=login(client, "E21")).status_code == 200
    r = client.post(f"/api/projects/{pid}/actions/final_check", headers=pm, json={})
    assert r.status_code == 200, r.text
    assert r.json()["state"] == "AFTER_SALES"
    r = client.post(f"/api/projects/{pid}/actions/archive", headers=pm, json={"demo_override": True})
    assert r.status_code == 200, r.text
    p = state(client, pm, pid)
    assert (p["state"], p["progress_pct"]) == ("ARCHIVED", 100)

    states = [e["to_state"] for e in p["events"] if e["to_state"]]
    assert states == ["NEW", "DATE_PROPOSED", "ACCEPTED", "STOCK_REQUESTED", "PARTIAL_PICKED", "MERGED",
                      "DISPATCH_APPROVED", "LOADED", "ON_SITE", "INSTALLED", "DONE", "AFTER_SALES", "ARCHIVED"]
    assert all(e["ts"] and e["user_id"] for e in p["events"])


def test_late_before_photo_is_traced_and_reported(client, session):
    """Before photo more than 30 min after arrival: accepted, but logged and the manager is alerted."""
    from datetime import timedelta
    from sqlmodel import select
    from app import models as mm
    d = session.exec(select(mm.Dispatch).join(mm.Project, mm.Project.project_id == mm.Dispatch.project_id)
                     .where(mm.Project.state == "ON_SITE")).first()
    d.arrived_at = mm.utcnow() - timedelta(minutes=47)
    session.add(d); session.commit()
    for k in ("before", "after"):  # remove photos of this trip so the before photo can be taken now
        for ph in session.exec(select(mm.Photo).where(mm.Photo.project_id == d.project_id, mm.Photo.kind == k)).all():
            session.delete(ph)
    session.commit()
    crew_id = session.exec(select(mm.DispatchCrew).where(mm.DispatchCrew.dispatch_id == d.id)).first().employee_id
    r = client.post(f"/api/crew/missions/{d.id}/photo", headers=login(client, crew_id), data={"kind": "before"},
                    files={"file": ("x.png", png_bytes(), "image/png")})
    assert r.status_code == 200, r.text
    n = session.exec(select(mm.Notification).where(mm.Notification.title == f"{d.project_id}: late before photo")).first()
    assert n and n.kind == "risk" and "47 min after arrival (limit 30 min)" in n.body
    assert session.exec(select(mm.Event).where(mm.Event.project_id == d.project_id, mm.Event.type == "late_photo")).first()
