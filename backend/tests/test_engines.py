"""Engine tests: M1 (incl. the must-fail kit), M2, M3 (join, defer, 24 h rest, re-dispatch), M4, M5."""
from datetime import date, datetime, timedelta
from types import SimpleNamespace as NS

from app.constants import DEFAULTS
from app.engines.m1_compat import check_kit
from app.engines.m2_rank import rank
from app.engines.m3_dispatch import Job, Person, Veh, plan_day
from app.engines.m4_forecast import forecast_sku
from app.engines.m5_analytics import supplier_ranking

C = {k: float(v[0]) for k, v in DEFAULTS.items()}
ITEMS = {
    "PV-450": NS(category="panel", rated_w=450), "PV-550": NS(category="panel", rated_w=550),
    "INV-3.6": NS(category="inverter", rated_w=3600), "INV-5.0": NS(category="inverter", rated_w=5000),
    "BRK-DC-16": NS(category="breaker", rated_w=None), "BRK-AC-20": NS(category="breaker", rated_w=None),
    "BRK-AC-32": NS(category="breaker", rated_w=None), "CAB-EARTH-6": NS(category="cable", rated_w=None),
}
T36 = {"PV-450": 8, "INV-3.6": 1, "BRK-DC-16": 1, "BRK-AC-20": 1, "CAB-EARTH-6": 1}
T55 = {"PV-550": 10, "INV-5.0": 1, "BRK-DC-16": 1, "BRK-AC-32": 1, "CAB-EARTH-6": 1}


# ---------------------------------------------------------------- M1
def test_m1_templates_pass():
    assert check_kit(T36, ITEMS, T36, C).ok
    assert check_kit(T55, ITEMS, T55, C).ok


def test_m1_must_fail_550_panels_with_3_6_inverter():
    kit = {**T36, "PV-450": 0, "PV-550": 10}
    r = check_kit(kit, ITEMS, T36, C)
    assert not r.ok
    dc = next(c for c in r.checks if c.code == "dc_ac")
    assert not dc.ok and "1.53" in dc.message and "overload" in dc.message


def test_m1_wrong_breaker_and_missing_part():
    r = check_kit({**T36, "BRK-AC-20": 0, "BRK-AC-32": 1}, ITEMS, T36, C)
    assert not next(c for c in r.checks if c.code == "ac_breaker").ok
    assert "BRK-AC-20" in " ".join(r.reasons)
    r = check_kit({**T36, "CAB-EARTH-6": 0}, ITEMS, T36, C)
    assert not r.ok and "missing CAB-EARTH-6" in " ".join(r.reasons)


def test_m1_dc_instead_of_ac_breaker():
    r = check_kit({**T36, "BRK-AC-20": 0, "BRK-DC-16": 2}, ITEMS, T36, C)
    assert not r.ok
    assert any("exactly one AC breaker" in x for x in r.reasons)


# ---------------------------------------------------------------- M2
def _emp(i, drv=False, elec=False):
    return NS(employee_id=f"E{i:02d}", is_driver=drv, electrician_certified=elec)


def test_m2_excludes_steg_pending_and_explains():
    day = date(2026, 12, 10)
    mk = lambda pid, pay, km, steg="approved": NS(project_id=pid, steg_status=steg, launch_date=day,  # noqa: E731
                                                 requested_date=day, est_road_km_from_W1=km, payment_pct=pay)
    ps = [mk("A1", 100, 5), mk("A2", 50, 5), mk("A3", 100, 5, "pending")]
    lines = {p.project_id: {"PV-450": 8} for p in ps}
    crew = [_emp(7, drv=True), _emp(8, elec=True), _emp(10)]
    res = rank(ps, lines, {"PV-450": 100}, crew, [], C, date(2026, 12, 1))
    assert [r.project_id for r in res] == ["A1", "A2", "A3"]
    assert res[2].excluded and "R11" in res[2].excluded
    assert set(res[0].parts) == {"crew", "distance", "payment", "stock", "urgency"}
    assert res[0].parts["payment"] == 1.0 and res[1].parts["payment"] == 0.5


# ---------------------------------------------------------------- M3
DAY = date(2026, 12, 15)
VEH = [Veh("V01", "D-Max", "pickup", 2, 1000, 9.5), Veh("V02", "D-Max", "pickup", 2, 1000, 9.5),
       Veh("V03", "Caddy Cargo", "van", 3, 650, 7.5), Veh("V04", "Canter", "truck", 5, 3000, 14.0)]


def people(last_return=None):
    return [Person("E07", "Hichem", True, "B,C", False, last_return), Person("E08", "Khaled", False, "B", True),
            Person("E09", "Skander", True, "B,C", False), Person("E10", "Nour", False, "", False),
            Person("E11", "Firas", False, "B", False), Person("E12", "Oussema", True, "B,C", False),
            Person("E13", "Marwa", False, "B", True), Person("E14", "Rached", False, "", False),
            Person("E15", "Ahmed", True, "B", False)]


def job(pid, lat, lon, w=427.0, kwp=3.6, req=DAY, island=False):
    return Job(pid, lat, lon, w, 7, kwp, req, island)


def test_m3_joins_two_nearby_projects():
    jobs = [job("A1", 34.7623, 10.7395), job("A2", 34.7282, 10.7398), job("A3", 34.7657, 10.7662)]
    # Only the truck is free -> to serve 3 projects it must join two of them
    plan = plan_day(DAY, jobs, [VEH[3], VEH[2]], people(), C)
    joined = [a for a in plan.assignments if len(a.project_ids) == 2]
    assert joined, plan
    assert joined[0].vehicle_id == "V04"
    assert any("detour" in r and "R09" in r for r in joined[0].reasons)
    assert sum(len(a.project_ids) for a in plan.assignments) == 3


def test_m3_defers_far_wasteful_project_with_reason():
    jobs = [job("A18", 37.24866, 9.88177, kwp=1.5), job("A09", 34.76227, 10.73947)]  # small kit in Bizerte vs Sfax
    plan = plan_day(DAY, jobs, VEH, people(), C)
    assert "A18" in plan.deferred
    assert "of work" in " ".join(plan.deferred["A18"]) or "Wasteful" in " ".join(plan.deferred["A18"])
    assert any("A09" in a.project_ids for a in plan.assignments)


def test_m3_manager_override_forces_wasteful_trip():
    c = {**C, "reject_cost_per_kwp": 10}  # every trip is "wasteful" now
    jobs = [job("A09", 34.76227, 10.73947)]
    assert "A09" in plan_day(DAY, jobs, VEH, people(), c).deferred
    forced = plan_day(DAY, jobs, VEH, people(), c, force={"A09"})
    assert forced.assignments and any("override" in r for r in forced.assignments[0].reasons)


def test_m3_driver_rest_24h():
    yesterday_evening = datetime(2026, 12, 14, 18, 0)
    ppl = [p for p in people() if p.employee_id in ("E07", "E08", "E10")]
    ppl[0].last_return = yesterday_evening  # the only driver came back 14 h before departure
    plan = plan_day(DAY, [job("A09", 34.76227, 10.73947)], VEH, ppl, C)
    assert not plan.assignments and "A09" in plan.deferred
    ppl[0].last_return = datetime(2026, 12, 13, 18, 0)  # 38 h of rest -> allowed
    plan = plan_day(DAY, [job("A09", 34.76227, 10.73947)], VEH, ppl, C)
    assert plan.assignments and plan.assignments[0].driver == "E07"
    assert any("rested" in r for r in plan.assignments[0].reasons)


def test_m3_hard_rules_payload_seats_licence_electrician():
    plan = plan_day(DAY, [job("A1", 34.76, 10.74, w=579.1, kwp=5.5)], VEH, people(), C)
    a = plan.assignments[0]
    veh = next(v for v in VEH if v.vehicle_id == a.vehicle_id)
    assert veh.payload >= 579.1 and veh.seats >= len(a.crew)
    assert any(p.electrician for p in people() if p.employee_id in a.crew)
    if veh.type == "truck":
        assert "C" in next(p for p in people() if p.employee_id == a.driver).licence
    # no electrician available -> nothing proposed
    ppl = [p for p in people() if not p.electrician]
    assert not plan_day(DAY, [job("A1", 34.76, 10.74)], VEH, ppl, C).assignments


def test_m3_kerkennah_ferry_reason():
    plan = plan_day(DAY, [job("A17", 34.71379, 11.16817, island=True)], VEH, people(), C)
    assert plan.assignments and any("ferry" in r for r in plan.assignments[0].reasons)
    assert plan.assignments[0].cost_parts["ferry"] == C["ferry_cost_tnd"]


# ---------------------------------------------------------------- M4, M5
def test_m4_shortage_and_latest_order_date():
    today = date(2026, 12, 1)
    committed = [(today + timedelta(days=d), 10, f"A{d:05d}") for d in (5, 8, 12, 15, 20)]  # 50 panels
    f = forecast_sku("PV-550", 46, 7, [0.5] * 90, committed, [], C, today)
    assert f.shortage_project == "A00020"
    assert f.latest_order_date == today + timedelta(days=20 - 7)
    assert f.reorder_qty > 0 and f.risk in ("risk", "blocked")


def test_m4_rising_demand_flag():
    f = forecast_sku("X", 100, 3, [1.0] * 76 + [3.0] * 14, [], [], C, date(2026, 12, 1))
    assert not forecast_sku("Y", 100, 3, [1.0] * 90, [], [], C, date(2026, 12, 1)).rising
    assert f.rising


def test_m5_supplier_ranking_penalises_late_deliveries():
    sups = [NS(supplier_id="S1", name="A", quality_score_10=9, lead_time_days=3),
            NS(supplier_id="S2", name="B", quality_score_10=9, lead_time_days=3)]
    d = date(2026, 5, 1)
    orders = [NS(supplier_id="S1", expected_on=d, received_on=d), NS(supplier_id="S2", expected_on=d,
                                                                     received_on=d + timedelta(days=4))]
    r = supplier_ranking(sups, orders)
    assert r[0].supplier_id == "S1" and r[1].late == 1


def test_m3_regional_project_gets_a_two_day_trip_with_overnight_stay():
    # Sayada: ~134 km by road from W1, 7 h install -> more than one workday, allowed as a two-day regional trip
    plan = plan_day(DAY, [job("A90001", 35.6693, 10.8925, kwp=6.3)], VEH, people(), C)
    assert len(plan.assignments) == 1
    a = plan.assignments[0]
    assert a.hours > C["workday_hours"] and a.cost_parts["overnight"] > 0
    assert any("overnight stay" in r for r in a.reasons)
    assert a.returns - a.departure > timedelta(hours=24 - 1)  # back the next day
