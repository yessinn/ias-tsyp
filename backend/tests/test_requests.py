"""Client portal, distance rule, chatbot checks (AI mocked), survey, automatic sizing, technical approval."""
from datetime import datetime, timedelta

from sqlmodel import select

from app import models as m
from app.constants import DEFAULTS
from app.engines.m1_compat import check_kit
from app.engines.m8_sizing import size
from app.services import llm
from conftest import login

C = {k: float(v[0]) for k, v in DEFAULTS.items()}
MONTHS = [300, 280, 270, 290, 350, 480, 600, 640, 520, 360, 290, 300]


def info(phase="single", L=10, W=8, system="grid", months=MONTHS):
    return {"consumption": {"monthly_kwh": months, "increase_pct": 0},
            "property": {"address": "x", "roof_type": "concrete", "length_m": L, "width_m": W, "age_years": 10, "condition": "good", "shading": "none"},
            "electrical": {"phase": phase, "main_breaker_a": 32}, "preferences": {"system": system, "inverter_location": "garage"},
            "documents": {"ownership": True, "cin": True, "steg": True}}


# ---------------------------------------------------------------- M8 sizing
def test_sizing_single_phase_matches_catalogue_and_m1(session):
    sz = size(info(), C)
    assert sz.ok and sz.lines["INV-3.6"] == 1 and sz.lines["BRK-AC-20"] == 1
    items = {i.sku: i for i in session.exec(select(m.Item)).all()}
    assert check_kit(sz.lines, items, sz.lines, C).ok


def test_sizing_three_phase_uses_4_pole_breaker(session):
    big = [x * 2.2 for x in MONTHS]
    sz = size(info("three", 14, 11, months=big), C)
    assert sz.ok and any(k.startswith("INV-T") for k in sz.lines) and any(k.startswith("BRK-AC4") for k in sz.lines)
    items = {i.sku: i for i in session.exec(select(m.Item)).all()}
    assert check_kit(sz.lines, items, sz.lines, C).ok
    wrong = {**sz.lines}; wrong.pop(next(k for k in wrong if k.startswith("BRK-AC4"))); wrong["BRK-AC-20"] = 1
    assert not check_kit(wrong, items, sz.lines, C).ok  # 2-pole breaker on a three-phase inverter is refused


def test_sizing_refuses_hybrid_and_small_roof():
    assert not size(info(system="hybrid"), C).ok
    r = size(info(L=2, W=2), C)
    assert not r.ok and "too small" in " ".join(r.reasons)


# ---------------------------------------------------------------- portal + distance rule
def submit(client, lat, lon):
    r = client.post("/api/public/requests", json={"name": "Test Client", "phone": "+216 22 333 444", "address": "x", "lat": lat, "lon": lon})
    assert r.status_code == 201, r.text
    return r.json()["tracking_code"]


def rid_of(session, code):
    return session.exec(select(m.InstallRequest).where(m.InstallRequest.tracking_code == code)).first().request_id


def test_near_request_needs_engineer_visit_then_manager_approves(client, session):
    code = submit(client, 34.80, 10.79)  # Sakiet Eddaier, ~12 km
    track = client.get(f"/api/public/requests/{code}").json()
    assert track["progress"] == 15 and track["scene"] == "review"
    rid = rid_of(session, code)
    pm = login(client, "E01")
    assert client.post(f"/api/requests/{rid}/accept", headers=pm, json={}).status_code == 422  # engineer required
    when = (datetime.now() + timedelta(days=1)).isoformat()
    r = client.post(f"/api/requests/{rid}/accept", headers=pm, json={"engineer_id": "E16", "visit_at": when})
    assert r.status_code == 200 and r.json()["status"] == "SURVEY_SCHEDULED"
    assert client.get(f"/api/public/requests/{code}").json()["scene"] == "engineers"
    eng = login(client, "E16")
    assert client.post(f"/api/visits/{rid}/submit", headers=login(client, "E17"), json={"info": info()}).status_code == 409
    bad = info(); bad["consumption"]["monthly_kwh"] = [100] * 5
    assert client.post(f"/api/visits/{rid}/submit", headers=eng, json={"info": bad}).status_code == 422
    r = client.post(f"/api/visits/{rid}/submit", headers=eng, json={"info": info()})
    assert r.status_code == 200 and r.json()["status"] == "KIT_PROPOSED" and r.json()["kit"]["ok"]
    assert client.post(f"/api/requests/{rid}/approve", headers=pm).status_code == 403  # technical manager only
    r = client.post(f"/api/requests/{rid}/approve", headers=login(client, "E18"))
    assert r.status_code == 200 and r.json()["status"] == "QUOTE_SENT"
    v = client.get(f"/api/public/requests/{code}").json()
    q = v["quote"]
    assert v["progress"] == 43 and q["total_tnd"] > q["total_ht_tnd"] > q["equipment_tnd"] > 0
    assert q["options"]["prosol"]["net_tnd"] < q["options"]["cash"]["net_tnd"] and q["savings_tnd_year"] > 0
    name = session.get(m.InstallRequest, rid).name
    # signature must be the client's name
    assert client.post(f"/api/public/requests/{code}/quote/accept", json={"financing": "prosol", "signed_name": "Someone Else"}).status_code == 422
    v = client.post(f"/api/public/requests/{code}/quote/accept", json={"financing": "prosol", "signed_name": name.upper()}).json()
    pid = v["project_id"]
    d = client.get(f"/api/projects/{pid}", headers=pm).json()
    assert d["state"] == "NEW" and d["compat"]["ok"] and d["payment_pct"] == 0  # nothing counts before finance validates
    pays = client.get(f"/api/finance/payments?project_id={pid}", headers=pm).json()
    dep = next(x for x in pays if x["kind"] == "deposit")
    assert dep["status"] == "pending" and any(x["kind"] == "subsidy" for x in pays)
    assert client.post(f"/api/finance/payments/{dep['id']}/validate", headers=login(client, "E21")).status_code == 200
    assert client.get(f"/api/projects/{pid}", headers=pm).json()["payment_pct"] > 0
    assert v["progress"] >= 45 and v["label"] == "We are preparing your STEG file"
    # R11: no warehouses before STEG approval; the file is done in order
    f = client.get(f"/api/projects/{pid}/admin-file", headers=pm).json()
    assert f["next"] == "submitted"  # documents were complete at the visit
    assert client.post(f"/api/projects/{pid}/admin-file/steg_approved", headers=pm, json={}).status_code == 409
    assert client.post(f"/api/projects/{pid}/admin-file/submitted", headers=pm, json={"note": "ref 2026/481"}).status_code == 200
    assert client.post(f"/api/projects/{pid}/admin-file/steg_approved", headers=pm, json={}).status_code == 200
    assert client.get(f"/api/projects/{pid}", headers=pm).json()["steg_status"] == "approved"
    assert client.post(f"/api/projects/{pid}/admin-file/reception_requested", headers=pm, json={}).status_code == 409  # after install


def test_far_request_goes_to_chatbot_and_ai_spots_sonede(client, session, monkeypatch):
    code = submit(client, 34.4250, 8.7842)  # Gafsa, > 100 km
    rid = rid_of(session, code)
    r = client.post(f"/api/requests/{rid}/accept", headers=login(client, "E01"), json={})
    assert r.status_code == 200 and r.json()["channel"] == "chatbot"
    import io
    from PIL import Image
    buf = io.BytesIO(); Image.new("RGB", (60, 40), "white").save(buf, "PNG"); photo = buf.getvalue()
    monkeypatch.setattr(llm, "ask_json", lambda *a, **k: {"issuer": "SONEDE", "is_electricity_bill": False})
    v = client.post(f"/api/public/requests/{code}/chat", data={"text": ""}, files={"file": ("b.png", photo, "image/png")}).json()
    assert "SONEDE" in v["chat"][-1]["text"] and v["status"] == "CHATBOT"
    monkeypatch.setattr(llm, "ask_json", lambda *a, **k: None)  # offline: rule checks only
    send = lambda text="", f=None: client.post(f"/api/public/requests/{code}/chat", data={"text": text},  # noqa: E731
                                               files={"file": ("x.png", f, "image/png")} if f else None).json()
    send(f=photo)  # bill accepted (not verified automatically)
    assert "found 3" in send("100 200 300")["chat"][-1]["text"]
    send(" ".join(str(x) for x in MONTHS)); send("10")
    send("concrete roof 10 by 8 m, 12 years, good condition, no shading")
    send("three-phase, main breaker 40 A"); send(f=photo); send("garage wall"); send(f=photo); send(f=photo)
    v = send("none")
    assert v["status"] == "KIT_PROPOSED", v["chat"][-3:]
    assert client.get(f"/api/requests/{rid}", headers=login(client, "E18")).json()["kit"]["ok"]


def test_public_view_and_files_respect_privacy(client, session):
    code = submit(client, 34.80, 10.79)
    v = client.get(f"/api/public/requests/{code}").json()
    assert "phone" not in v and "lat" not in v and v["first_name"] == "Test"
    assert client.get("/api/public/requests/NOPE123456").status_code == 404
    assert client.get("/api/requests", headers=login(client, "E02")).status_code == 403


def test_assistant_answers_quote_requests_with_the_website_link(client, session):
    from app.services import chatbot
    for msg in ["Je veux un devis", "how much does it cost?", "9adech el prix?", "بقداش", "Quel est le prix ?", "send me a quotation"]:
        assert chatbot.wants_quote(msg, "text", False), msg
    for msg in ["310 290 280 300 360 520 640 690 560 380 300 320", "concrete roof 10 x 8, 6 years, good, no shading", "garage wall", "10"]:
        assert not chatbot.wants_quote(msg, "text", False), msg
    code = session.get(m.InstallRequest, "R0004").tracking_code
    before = session.get(m.InstallRequest, "R0004").chat_step
    r = client.post(f"/api/public/requests/{code}/chat", data={"text": "Je veux un devis svp"})
    chat = r.json()["chat"]
    assert "https://greenpower.com.tn/#" in chat[-2]["text"] and chat[-1]["text"].startswith("Let's continue:")
    session.expire_all()
    assert session.get(m.InstallRequest, "R0004").chat_step == before  # same question, nothing skipped


def test_client_can_decline_the_quotation(client, session):
    code = session.get(m.InstallRequest, "R0007").tracking_code
    v = client.get(f"/api/public/requests/{code}").json()
    assert v["status"] == "QUOTE_SENT" and v["quote"]["lines"]
    v = client.post(f"/api/public/requests/{code}/quote/decline", json={"reason": "Too expensive for now"}).json()
    assert v["status"] == "DECLINED" and v["scene"] == "rejected"
    assert client.post(f"/api/public/requests/{code}/quote/accept", json={"financing": "cash", "signed_name": "Nadia Ellouze"}).status_code == 409


def test_client_and_pm_agree_on_the_date_and_the_assistant_answers(client, session):
    from datetime import date, timedelta
    code = session.get(m.InstallRequest, "R0007").tracking_code
    name = session.get(m.InstallRequest, "R0007").name
    v = client.post(f"/api/public/requests/{code}/quote/accept", json={"financing": "cash", "signed_name": name}).json()
    pid, rid = v["project_id"], "R0007"
    pm = login(client, "E01")
    # the assistant answers process questions; asking for a person reaches the PM
    v = client.post(f"/api/public/requests/{code}/messages", json={"text": "Quels documents dois-je préparer ?"}).json()
    assert v["messages"][-1]["sender"] == "assistant" and "STEG bills" in v["messages"][-1]["text"]
    v = client.post(f"/api/public/requests/{code}/messages", json={"text": "Je voudrais parler à un conseiller"}).json()
    assert "advisor" in v["messages"][-1]["text"]
    # PM proposes a date from the conversation; the client asks for another one; the PM cannot accept meanwhile
    d1 = (date.today() + timedelta(days=6)).isoformat()
    client.post(f"/api/requests/{rid}/messages", headers=pm, json={"text": "Bonjour, nous proposons cette date.", "launch_date": d1})
    v = client.get(f"/api/public/requests/{code}").json()
    assert v["client_date"] == "proposed" and v["proposed_date"] == d1
    rr = client.post(f"/api/public/requests/{code}/date", json={"accept": False, "text": "Lundi matin impossible, mardi après-midi ?"})
    assert rr.status_code == 200, rr.text
    assert client.post(f"/api/projects/{pid}/actions/accept", headers=pm, json={}).status_code == 409
    d2 = (date.today() + timedelta(days=7)).isoformat()
    t = client.post(f"/api/requests/{rid}/messages", headers=pm, json={"text": "D'accord pour mardi.", "launch_date": d2}).json()
    assert [x["sender"] for x in t["messages"]][-2:] == ["client", "pm"] and t["client_date"] == "proposed"
    assert client.post(f"/api/public/requests/{code}/date", json={"accept": True}).json()["client_date"] == "accepted"
    assert client.post(f"/api/projects/{pid}/actions/accept", headers=pm, json={}).status_code == 200
