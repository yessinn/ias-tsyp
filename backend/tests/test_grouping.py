"""M10 regional grouping: rules on pure candidates, then the live flow with PM approval and reservations."""
from app.constants import DEFAULTS
from app.engines.m10_grouping import Cand, classify, propose, straight_km

C = {k: float(v[0]) for k, v in DEFAULTS.items()}
SOUSSE, SAYADA, SIDI_BOUZID, MONASTIR_FAR = (35.8256, 10.6084), (35.6680, 10.8920), (35.0382, 9.4849), (36.9, 8.75)


def cand(pid, where, pct, steg=True, stock=True, km=150):
    return Cand(pid, pid, where[0], where[1], pct, km, steg, stock)


def test_rules_per_project():
    a, b, c5 = cand("P4", SOUSSE, 50), cand("P7", SAYADA, 100), cand("P5", SOUSSE, 30)
    assert classify(c5, [a, b, c5], C).key == "blocked_payment"
    assert classify(a, [a, b, c5], C).key == "waiting_group"
    assert "100 km radius" in classify(a, [a, b], C).reason
    assert classify(b, [a, b], C).key == "independent"
    assert classify(cand("L", SOUSSE, 50, km=40), [], C).key == "local"
    assert classify(cand("S", SOUSSE, 60, steg=False), [], C).key == "admin_hold"


def test_group_needs_a_fully_paid_project_and_the_radius():
    a, b, c5 = cand("P4", SOUSSE, 50), cand("P7", SAYADA, 100), cand("P5", SOUSSE, 30)
    assert 30 < straight_km(SOUSSE, SAYADA) < 45
    groups = propose([a, c5], C)
    assert groups == []  # no fully paid project yet
    groups = propose([a, b, c5], C)
    assert [sorted(p for p, _ in g["members"]) for g in groups] == [["P4", "P7"]]  # P5 excluded (30%)
    far = cand("PX", MONASTIR_FAR, 100)
    assert propose([a, far], C) == []  # beyond 100 km
    assert propose([cand("P6", SIDI_BOUZID, 100)], C) == []  # fully paid alone: no group, goes independent


def test_not_hardcoded_any_towns():
    tozeur, nefta = (33.92, 8.13), (33.87, 7.88)
    g = propose([cand("T1", tozeur, 100, km=400), cand("T2", nefta, 70, km=420)], C)
    assert len(g) == 1 and {p for p, _ in g[0]["members"]} == {"T1", "T2"}
