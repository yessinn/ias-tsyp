"""Regional grouping through the real flows: request, assistant, technical approval, signed quotation, STEG file, payment."""
from types import SimpleNamespace

from sqlmodel import select

from app import models as m
from app.services import requests_flow as flow
from app.services.admin_file import mark
from app.services.finance import record

from conftest import login


def client_project(session, name, lat, lon, financing, pct, months):
    r = flow.create(session, name, "+216 20 000 000", "Test address", lat, lon)
    flow.accept(session, r, session.get(m.Employee, "E01"), None, None)
    info = {"consumption": {"monthly_kwh": months, "increase_pct": 5},
            "property": {"address": "Test address", "roof_type": "concrete", "length_m": 11, "width_m": 9, "age_years": 9, "condition": "good", "shading": "none"},
            "electrical": {"phase": "single", "main_breaker_a": 32}, "preferences": {"system": "grid", "inverter_location": "garage"},
            "documents": {"ownership": True, "cin": True, "steg": True}}
    flow.complete_info(session, r, info, "chatbot")
    flow.approve(session, r, session.get(m.Employee, "E18"))
    p = flow.accept_quote(session, r, financing, name)
    for x in session.exec(select(m.Payment).where(m.Payment.project_id == p.project_id)).all():
        session.delete(x)
    session.flush()
    record(session, p, "client", round(p.contract_value_tnd * pct / 100, 1), "deposit", "transfer", "test")
    for step in ("submitted", "steg_approved"):
        mark(session, p, step, SimpleNamespace(employee_id="E01"))
    session.commit()
    return p.project_id


def validate_all(client, pm, fin, pid):
    for x in client.get(f"/api/finance/payments?project_id={pid}&status=pending", headers=pm).json():
        assert client.post(f"/api/finance/payments/{x['id']}/validate", headers=fin).status_code == 200


def test_regional_grouping_through_the_real_flows(client, session):
    pm, fin = login(client, "E01"), login(client, "E21")
    assert client.get("/api/projects/A00010/planning", headers=pm).json()["key"] == "waiting_group"
    months = [360, 330, 320, 340, 410, 560, 700, 750, 590, 420, 350, 370]
    p5 = client_project(session, "Client Sousse Thirty", 35.8300, 10.5950, "cash", 30, months)
    validate_all(client, pm, fin, p5)
    assert client.get(f"/api/projects/{p5}/planning", headers=pm).json()["key"] == "blocked_payment"
    p6 = client_project(session, "Client Sidi Bouzid", 35.0382, 9.4849, "bank", 100, months)
    validate_all(client, pm, fin, p6)
    assert client.get(f"/api/projects/{p6}/planning", headers=pm).json()["key"] == "independent"
    p7 = client_project(session, "Client Sayada", 35.6680, 10.8920, "bank", 100, months)
    validate_all(client, pm, fin, p7)
    g = next(x for x in client.get("/api/regions", headers=pm).json()["groups"] if x["status"] == "proposed")
    assert {x["project_id"] for x in g["members"]} == {"A00010", p7}  # 30% project left out
    assert client.post(f"/api/regions/groups/{g['group_id']}/decide", headers=pm, json={"approve": True}).status_code == 200
    assert client.get("/api/projects/A00010/planning", headers=pm).json()["key"] == "grouped"
    session.expire_all()
    assert session.exec(select(m.StockReservation).where(m.StockReservation.project_id == p7)).first()
