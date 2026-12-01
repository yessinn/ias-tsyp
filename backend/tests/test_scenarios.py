"""Demo scenarios 2-8 + forbidden transitions + role guards + privacy."""
from datetime import date, timedelta

from sqlmodel import select

from app import models as m
from app.state_machine import check_idle
from conftest import login
from test_happy_path import next_weekday, pick_cart


def new_project(client, pm, **over):
    launch = next_weekday(date.today() + timedelta(days=6))
    body = {"client_name": "Scenario Client", "town": "Sfax ville", "lat": 34.745, "lon": 10.76, "payment_pct": 100,
            "template_id": "T3.6", "requested_date": str(launch), "launch_date": str(launch),
            "steg_status": "approved", **over}
    r = client.post("/api/projects", headers=pm, json=body)
    assert r.status_code == 201, r.text
    return r.json()


def to_merged(client, pm):
    p = new_project(client, pm)
    pid = p["project_id"]
    for a in ("accept", "request_stock"):
        assert client.post(f"/api/projects/{pid}/actions/{a}", headers=pm, json={}).status_code == 200
    pick_cart(client, login(client, "E02"), pid)
    pick_cart(client, login(client, "E03"), pid)
    return pid, p


# ---------------------------------------------------------------- scenario 2: wrong kit blocked before approval
def test_wrong_kit_blocked_before_accept(client):
    pm = login(client, "E01")
    lines = {"PV-550": 10, "INV-3.6": 1, "BRK-DC-16": 1, "BRK-AC-20": 1, "CAB-MC4-M": 2, "CAB-MC4-F": 2,
             "TIE-CAB": 1, "BOX-BRK": 2, "BOX-INV": 1, "BAL-25": 8, "CAB-EARTH-6": 1, "RAIL-2M": 4,
             "RAIL-1M": 12, "CLAMP-AL": 4}
    p = new_project(client, pm, lines=lines)
    assert not p["compat"]["ok"]
    r = client.post(f"/api/projects/{p['project_id']}/actions/accept", headers=pm, json={})
    assert r.status_code == 409
    assert any("DC/AC ratio" in x and "1.53" in x for x in r.json()["reasons"])


# ---------------------------------------------------------------- scenario 3: wrong pick -> red, stock unchanged
def test_wrong_breaker_scan_rejected_stock_unchanged(client, session):
    pm = login(client, "E01")
    pid = new_project(client, pm)["project_id"]
    for a in ("accept", "request_stock"):
        client.post(f"/api/projects/{pid}/actions/{a}", headers=pm, json={})
    w2 = login(client, "E03")
    cart = next(c for c in client.get("/api/warehouse/queue", headers=w2).json()["open"] if c["project_id"] == pid)
    line = next(ln for ln in cart["lines"] if ln["sku"] == "BRK-AC-20")
    stock_before = session.get(m.Item, "BRK-AC-20").stock_qty
    client.post(f"/api/warehouse/carts/{cart['cart_id']}/light", json={"line_id": line["id"]}, headers=w2)
    r = client.post(f"/api/warehouse/carts/{cart['cart_id']}/scan", headers=w2,
                    json={"line_id": line["id"], "qr": "SKU|BRK-AC-32", "qty": 1})
    assert r.status_code == 409 and "Wrong item" in r.json()["detail"]
    from app.services import hardware
    assert hardware.shelf_state["w2"]["color"] == "red"
    after = client.get(f"/api/warehouse/carts/{cart['cart_id']}", headers=w2).json()
    assert next(ln for ln in after["lines"] if ln["id"] == line["id"])["qty_picked"] == 0
    session.expire_all()
    assert session.get(m.Item, "BRK-AC-20").stock_qty == stock_before
    assert client.post(f"/api/warehouse/carts/{cart['cart_id']}/approve", headers=w2).status_code == 409


def test_scan_requires_lit_slot(client):
    pm = login(client, "E01")
    pid = new_project(client, pm)["project_id"]
    for a in ("accept", "request_stock"):
        client.post(f"/api/projects/{pid}/actions/{a}", headers=pm, json={})
    w1 = login(client, "E02")
    cart = next(c for c in client.get("/api/warehouse/queue", headers=w1).json()["open"] if c["project_id"] == pid)
    ln = cart["lines"][0]
    r = client.post(f"/api/warehouse/carts/{cart['cart_id']}/scan", headers=w1,
                    json={"line_id": ln["id"], "qr": f"SKU|{ln['sku']}", "qty": 1})
    assert r.status_code == 409 and "lights" in r.json()["detail"]


# ---------------------------------------------------------------- scenario 4: idle alert
def test_idle_alert_second_notification(client, session):
    pm = login(client, "E01")
    pid = new_project(client, pm)["project_id"]
    p = session.get(m.Project, pid)
    p.state_since = p.state_since - timedelta(minutes=5)
    session.commit()
    assert check_idle(session) == 1
    notes = client.get("/api/notifications", headers=pm).json()
    assert any(n["project_id"] == pid and "waiting" in n["title"] for n in notes)
    assert check_idle(session) == 0  # not repeated every cycle


# ---------------------------------------------------------------- scenario 5: dispatch re-plan after breakdown
def test_breakdown_redispatches(client):
    pm = login(client, "E01")
    pid, p = to_merged(client, pm)
    day = p["launch_date"]
    plan = client.post("/api/dispatch/propose", headers=pm, json={"day": day, "project_ids": [pid]}).json()
    v = plan["assignments"][0]["vehicle_id"]
    assert client.post(f"/api/dispatch/{pid}/approve", headers=pm).status_code == 200
    r = client.post("/api/dispatch/breakdown", headers=pm, json={"vehicle_id": v, "day": day, "reason": "breakdown"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert pid in out["affected"]
    assert out["assignments"] and out["assignments"][0]["vehicle_id"] != v
    detail = client.get(f"/api/projects/{pid}", headers=pm).json()
    assert detail["state"] == "MERGED"  # waits for the manager to approve the new proposal


# ---------------------------------------------------------------- scenario 6: incident -> red ticket, same pick flow
def test_incident_returns_card_to_stock_request(client):
    pm = login(client, "E01")
    pid, _ = to_merged(client, pm)
    crew_h = login(client, "E08")  # any role may raise an incident
    r = client.post("/api/incidents", headers=crew_h,
                    json={"project_id": pid, "type": "missing part on site", "lines": {"CAB-EARTH-6": 1}})
    assert r.status_code == 200, r.text
    assert r.json()["state"] == "STOCK_REQUESTED" and r.json()["ticket_id"].startswith("TK")
    w2 = login(client, "E03")
    tickets = [c for c in client.get("/api/warehouse/queue", headers=w2).json()["open"] if c["project_id"] == pid]
    assert tickets and tickets[0]["ticket_id"] == r.json()["ticket_id"]
    pick_cart(client, w2, pid)
    d = client.get(f"/api/projects/{pid}", headers=pm).json()
    assert d["state"] == "MERGED"  # only one warehouse involved -> merged straight away


# ---------------------------------------------------------------- scenario 7: forecast shortage
def test_purchasing_sees_shortage_and_order_date(client):
    buy = login(client, "E04")
    rows = client.get("/api/purchasing/forecast", headers=buy).json()
    pv550 = next(r for r in rows if r["sku"] == "PV-550")
    assert pv550["shortage_project"] and pv550["latest_order_date"]
    assert pv550["reorder_qty"] > 0 and pv550["risk"] in ("risk", "blocked")


# ---------------------------------------------------------------- scenario 8: privacy
def test_stock_manager_api_has_no_client_data(client, session):
    pm = login(client, "E01")
    pid, _ = to_merged(client, pm)
    names = [c.client_name for c in session.exec(select(m.Client)).all()]
    for emp in ("E02", "E03"):
        h = login(client, emp)
        bodies = [client.get("/api/warehouse/queue", headers=h).text]
        q = client.get("/api/warehouse/queue", headers=h).json()
        for c in q["open"] + q["recent"]:
            bodies.append(client.get(f"/api/warehouse/carts/{c['cart_id']}", headers=h).text)
            bodies.append(client.get(f"/api/warehouse/carts/{c['cart_id']}/label", headers=h).text)
        blob = " ".join(bodies)
        for key in ('"client_name"', '"client_id"', '"lat"', '"lon"', '"town"'):
            assert key not in blob, key
        for n in names:
            assert n not in blob, n
        assert client.get(f"/api/projects/{pid}", headers=h).status_code == 403


# ---------------------------------------------------------------- forbidden transitions and role guards
def test_forbidden_transitions(client):
    pm = login(client, "E01")
    p = new_project(client, pm, launch_date=None)
    pid = p["project_id"]
    assert client.post(f"/api/projects/{pid}/actions/accept", headers=pm, json={}).status_code == 409  # NEW
    assert client.post(f"/api/projects/{pid}/actions/archive", headers=pm, json={}).status_code == 409
    assert client.post(f"/api/projects/{pid}/actions/teleport", headers=pm, json={}).status_code == 400
    for emp in ("E02", "E04", "E07"):
        assert client.post(f"/api/projects/{pid}/actions/accept", headers=login(client, emp), json={}).status_code == 403


def test_steg_pending_blocks_past_accepted(client):
    pm = login(client, "E01")
    pid = new_project(client, pm, steg_status="pending")["project_id"]
    assert client.post(f"/api/projects/{pid}/actions/accept", headers=pm, json={}).status_code == 200
    r = client.post(f"/api/projects/{pid}/actions/request_stock", headers=pm, json={})
    assert r.status_code == 409 and "R11" in r.json()["detail"]


def test_past_launch_date_refused(client):
    pm = login(client, "E01")
    r = client.post("/api/projects", headers=pm, json={
        "client_name": "Past Date", "town": "Sfax ville", "lat": 34.74, "lon": 10.76, "payment_pct": 50,
        "template_id": "T3.6", "requested_date": "2026-01-05", "launch_date": "2020-01-01", "steg_status": "approved"})
    assert r.status_code == 409 or r.status_code == 422


def test_cross_warehouse_and_crew_object_guards(client):
    pm = login(client, "E01")
    pid = new_project(client, pm)["project_id"]
    for a in ("accept", "request_stock"):
        client.post(f"/api/projects/{pid}/actions/{a}", headers=pm, json={})
    w1, w2 = login(client, "E02"), login(client, "E03")
    w1_cart = next(c for c in client.get("/api/warehouse/queue", headers=w1).json()["open"] if c["project_id"] == pid)
    assert client.get(f"/api/warehouse/carts/{w1_cart['cart_id']}", headers=w2).status_code == 403
    assert client.post("/api/crew/missions/1/depart", headers=login(client, "E14")).status_code in (404, 409)
    assert client.get("/api/warehouse/queue").status_code == 401
    assert client.get("/api/purchasing/forecast", headers=w1).status_code == 403


def test_photo_upload_rejects_non_images(client, session):
    pm = login(client, "E01")
    on_site = session.exec(select(m.Project).where(m.Project.state == "ON_SITE")).first()
    dsp = session.exec(select(m.Dispatch).where(m.Dispatch.project_id == on_site.project_id)).first()
    member = session.exec(select(m.DispatchCrew).where(m.DispatchCrew.dispatch_id == dsp.id)).first()
    h = login(client, member.employee_id)
    r = client.post(f"/api/crew/missions/{dsp.id}/photo", headers=h, data={"kind": "before"},
                    files={"file": ("../../evil.png", b"<?php echo 1; ?>", "image/png")})
    assert r.status_code == 415
    assert pm  # PM token unused; keeps fixture symmetrical


# ---------------------------------------------------------------- login
def test_login_requires_the_right_password(client, session):
    email = session.get(m.Employee, "E01").email
    assert email == "mohamed.trabelsi.pm@gpc.com"
    assert session.get(m.Employee, "E19").email == "ahmad.bensalah.pm@gpc.com"
    assert client.post("/api/auth/login", json={"email": email, "password": "wrong"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": "nobody.x.pm@gpc.com", "password": "gpc2026"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": email}).status_code == 422
    r = client.post("/api/auth/login", json={"email": email.upper(), "password": "gpc2026"})
    assert r.status_code == 200 and "password_hash" not in r.text and "pbkdf2" not in r.text and r.json()["user"]["app_role"] == "pm"
    stored = session.get(m.Employee, "E01").password_hash
    assert stored.startswith("pbkdf2_sha256$") and "gpc2026" not in stored
    assert client.get("/api/auth/users").status_code in (404, 405)  # no public list of staff


def test_failed_sign_ins_are_limited_but_good_ones_are_not(client, session):
    from app.routers import auth
    auth._hits.clear()
    email = session.get(m.Employee, "E01").email
    for _ in range(25):
        assert client.post("/api/auth/login", json={"email": email, "password": "gpc2026"}).status_code == 200
    codes = [client.post("/api/auth/login", json={"email": email, "password": "bad"}).status_code for _ in range(12)]
    assert codes[:10] == [401] * 10 and codes[10:] == [429, 429]
    auth._hits.clear()
