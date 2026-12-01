"""M11 people: punctuality score, streak / month rules, HR approval, and records made by real actions."""
from datetime import datetime, timedelta

from sqlmodel import select

from app import models as m
from app.constants import DEFAULTS
from app.engines.m11_people import Rec, awards, score
from app.services import hr
from conftest import login

C = {k: float(v[0]) for k, v in DEFAULTS.items()}
T0 = datetime(2026, 10, 1, 8)


def recs(pattern):
    return [Rec(i, T0 + timedelta(days=i), ok, 0 if ok else 30) for i, ok in enumerate(pattern)]


def test_score_counts_rate_delay_and_streak():
    sc = score(recs([True] * 8 + [False, False] + [True] * 5), C)
    assert sc["rate_pct"] == 87 and sc["streak"] == 5 and sc["best_streak"] == 8
    assert sc["score"] == round(100 * 13 / 15 - 30 / 6)
    assert score([], C)["score"] is None


def test_streak_rule_pays_every_five_and_restarts_after_a_late_one():
    rule = {"id": 1, "kind": "streak", "count": 5, "threshold_pct": 0}
    assert len(awards(rule, recs([True] * 4 + [False] + [True] * 4), T0)) == 0
    got = awards(rule, recs([True] * 5 + [False] + [True] * 10), T0)
    assert len(got) == 3 and len({a["key"] for a in got}) == 3


def test_month_rules_rate_and_warning():
    now = datetime(2026, 12, 1)
    oct_ = [Rec(i, datetime(2026, 10, 1 + i), i != 3, 25) for i in range(20)]
    rate = {"id": 2, "kind": "rate", "count": 8, "threshold_pct": 95}
    assert len(awards(rate, oct_, now)) == 1  # 19/20 = 95%: paid
    assert len(awards({**rate, "threshold_pct": 96}, oct_, now)) == 0
    assert len(awards({**rate, "threshold_pct": 90}, oct_, now)) == 1
    warn = {"id": 3, "kind": "late_count", "count": 3, "threshold_pct": 0}
    lates = [Rec(i, datetime(2026, 11, 2 + i), i % 2 == 0, 40) for i in range(6)]
    assert len(awards(warn, lates, now)) == 1


def test_hr_flow_rule_award_approval_and_finance_notice(client, session):
    e = session.get(m.Employee, "E10")
    base = m.utcnow() - timedelta(days=20)
    for i in range(10):
        hr.record(session, e.employee_id, "departure", f"A9{i}", base + timedelta(days=i * 2), base + timedelta(days=i * 2, minutes=2),
                  evaluate_now=False)
    session.commit()
    h = login(client, "E06")
    r = client.post("/api/hr/rules", json={"name": "10 in a row", "kind": "streak", "count": 10, "amount_tnd": 120, "scope": "crew"}, headers=h)
    assert r.status_code == 200 and r.json()["new_awards"] >= 1
    todo = [a for a in client.get("/api/hr/awards?status=proposed", headers=h).json() if a["rule"] == "10 in a row"]
    mine = next(a for a in todo if a["employee_id"] == "E10")
    assert client.post(f"/api/hr/awards/{mine['id']}/approve", headers=h).json()["status"] == "approved"
    assert client.post(f"/api/hr/awards/{mine['id']}/approve", headers=h).status_code == 409  # decided once
    session.expire_all()
    assert session.exec(select(m.Notification).where(m.Notification.to_role == "finance", m.Notification.title.contains("E10") == False,  # noqa: E712
                                                     m.Notification.title.contains("Nour"))).first()
    assert client.post("/api/hr/rules", json={"name": "x", "kind": "streak", "count": 5}, headers=login(client, "E01")).status_code == 403
    me = client.get("/api/hr/me", headers=login(client, "E10")).json()
    assert me["streak"] >= 10 and me["bonus_tnd"] >= 120


def test_crew_departure_is_recorded_for_the_whole_crew(session):
    d = session.exec(select(m.Dispatch)).first()
    n = len(session.exec(select(m.TimeRecord)).all())
    for dc in session.exec(select(m.DispatchCrew).where(m.DispatchCrew.dispatch_id == d.id)).all():
        hr.record(session, dc.employee_id, "departure", d.project_id, d.planned_departure, d.planned_departure + timedelta(minutes=25),
                  evaluate_now=False)
    late = session.exec(select(m.TimeRecord).where(m.TimeRecord.ref == d.project_id, m.TimeRecord.on_time == False)).all()  # noqa: E712
    assert len(session.exec(select(m.TimeRecord)).all()) > n and all(r.late_min == 15 for r in late)
