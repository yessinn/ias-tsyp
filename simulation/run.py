"""Experiment: December 2026, day by day, 20 projects. Policy A (manual) vs Policy B (our engines).

SIMULATED. Every number comes from this model and its assumptions (listed in ASSUMPTIONS and in the
report). Nothing here is a promise. Run: python simulation/run.py  [--seeds 100]

Shared world (same for A and B within a seed):
  - projects.csv (20 projects), vehicle_unavailability (V03 down 10-11 Dec, V02 16 Dec),
    employee_unavailability, the 4 scenario incidents of incidents.csv
  - STEG approval of "pending" projects arrives on a random December day
  - install time varies +-1 h around the planned hours
Policy A (manual): projects in requested-date order, first free vehicle that carries the load,
  first free people (a driver + 2), one project per trip, no compatibility check, no scan check,
  no rest rule. Wrong picks, kit mismatches and missing parts happen at the A rates.
Policy B (engines): M2-style priority (payment, distance, urgency), M3 dispatch (joins, rest rule,
  licence, electrician, cost rule; a project deferred twice is forced with a long day), M1 check
  at acceptance and departure, scan check at picking. Residual error = b_residual x A rates.
"""
import argparse
import csv
import math
import random
import statistics as st
import sys
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.constants import DEFAULTS  # noqa: E402
from app.engines.m3_dispatch import Job, Person, Veh, plan_day, route_km  # noqa: E402

SEED_DIR = ROOT / "data" / "seed"
OUT = ROOT / "simulation" / "out"
DAYS = [date(2026, 12, d) for d in range(1, 32) if date(2026, 12, d).weekday() < 5]
LOOKALIKE_LINES = 2  # one DC + one AC breaker per kit (3 look-alike breaker SKUs)

ASSUMPTIONS = {
    "wrong_pick_prob": 0.03,       # per look-alike line, manual picking (brief default, to confirm with GPC)
    "kit_mismatch_prob": 0.01,     # per project, manual kit without compatibility check
    "missing_part_prob": 0.02,     # per project, manual kit without BOM check
    "b_residual": 0.10,            # share of A error rates that still happens with our checks (scan skipped, etc.)
    "wrong_pick_rework_h": 4,      # crew hours lost per wrong pick (return trip + rework)
    "missing_part_rework_h": 5,
    "mismatch_cost_tnd": 2300,     # burnt inverter + rework (incidents.csv I02 baseline)
    "breakdown_idle_h": 4,         # crew idle when the vehicle breaks down on the road (I03)
}


def rows(name):
    with open(SEED_DIR / name, encoding="utf-8") as f:
        return list(csv.DictReader(f))


@dataclass
class Metrics:
    km: float = 0
    fuel_tnd: float = 0
    labor_tnd: float = 0
    idle_crew_h: float = 0
    late_projects: int = 0
    unserved: int = 0
    wrong_picks: int = 0
    kit_errors: int = 0
    incident_tnd: float = 0
    scenario_tnd: float = 0  # part of incident_tnd that comes from the 4 fixed scenario incidents
    rest_violations: int = 0
    trips: int = 0
    joined_trips: int = 0

    @property
    def total_tnd(self):
        return self.fuel_tnd + self.labor_tnd + self.incident_tnd

    @property
    def total_wo_scenario_tnd(self):
        return self.total_tnd - self.scenario_tnd


@dataclass
class World:
    jobs: list[Job]
    steg_day: dict[str, date]
    install_h: dict[str, float]
    vehicles: list[Veh]
    people: list[Person]
    v_off: list[tuple[str, date, date]]
    e_off: list[tuple[str, date, date]]
    payment: dict[str, int]
    rng_events: random.Random = field(default_factory=random.Random)


def build_world(seed: int) -> World:
    rng = random.Random(seed)
    projects = rows("projects.csv")
    jobs, steg, inst, pay = [], {}, {}, {}
    for p in projects:
        pid = p["project_id"]
        inst[pid] = float(p["install_hours"]) + rng.uniform(-1, 1)
        jobs.append(Job(pid, float(p["lat"]), float(p["lon"]), float(p["est_load_weight_kg"]), inst[pid], float(p["kwp"]),
                        date.fromisoformat(p["requested_date"]), island=p["town"] == "Kerkennah"))
        steg[pid] = date(2026, 12, 1) if p["steg_status"] == "approved" else rng.choice(DAYS[:15])
        pay[pid] = int(p["payment_pct"])
    vehicles = [Veh(v["vehicle_id"], v["model"], v["type"], int(v["max_persons"]), float(v["max_payload_kg"]),
                    float(v["fuel_l_per_100km"])) for v in rows("vehicles.csv")]
    people = [Person(e["employee_id"], e["name"], e["is_driver"] == "1", e["licence"], e["electrician_certified"] == "1")
              for e in rows("employees.csv") if e["team"] == "Field"]
    v_off = [(r["vehicle_id"], date.fromisoformat(r["date_from"]), date.fromisoformat(r["date_to"])) for r in rows("vehicle_unavailability.csv")]
    e_off = [(r["employee_id"], date.fromisoformat(r["date_from"]), date.fromisoformat(r["date_to"])) for r in rows("employee_unavailability.csv")]
    return World(jobs, steg, inst, vehicles, people, v_off, e_off, pay, random.Random(seed * 7919))


def off(lst, d):
    return {k for k, a, b in lst if a <= d <= b}


def trip_cost(km, hours, crew, veh: Veh, c, island):
    fuel = km * veh.fuel_l_100 / 100 * c["fuel_price_tnd_l"]
    labor = crew * hours * c["labor_rate_tnd_h"]
    return fuel + labor + (c["ferry_cost_tnd"] if island else 0), fuel, labor


def errors(m: Metrics, w: World, job: Job, km: float, veh: Veh, crew: int, c, scale: float, a):
    """Random kit/pick errors for one project; scale = 1 for A, b_residual for B."""
    r = w.rng_events
    for _ in range(LOOKALIKE_LINES):
        if r.random() < a["wrong_pick_prob"] * scale:
            m.wrong_picks += 1
            m.idle_crew_h += a["wrong_pick_rework_h"] * crew
            m.incident_tnd += a["wrong_pick_rework_h"] * crew * c["labor_rate_tnd_h"] + km * veh.fuel_l_100 / 100 * c["fuel_price_tnd_l"]
            m.km += km
    if r.random() < a["missing_part_prob"] * scale:
        m.kit_errors += 1
        m.idle_crew_h += a["missing_part_rework_h"] * crew
        m.incident_tnd += a["missing_part_rework_h"] * crew * c["labor_rate_tnd_h"] + km * veh.fuel_l_100 / 100 * c["fuel_price_tnd_l"]
        m.km += km
    if r.random() < a["kit_mismatch_prob"] * scale:
        m.kit_errors += 1
        m.incident_tnd += a["mismatch_cost_tnd"]


def scenario_incidents(m: Metrics, served_day: dict, policy: str, c, a):
    """The 4 incidents of incidents.csv. A suffers all of them; B prevents those its checks catch."""
    inc = {r["project_id"]: r for r in rows("incidents.csv")}
    for pid, r in inc.items():
        if pid not in served_day:
            continue
        cost = float(r["baseline_cost_tnd_fake"])
        if policy == "A":
            m.incident_tnd += cost
            m.scenario_tnd += cost
            m.idle_crew_h += a["breakdown_idle_h"] * 3 if r["type"] == "vehicle breakdown" else a["wrong_pick_rework_h"] * 3
            if r["type"] == "wrong breaker":
                m.wrong_picks += 1
            elif r["type"] != "vehicle breakdown":
                m.kit_errors += 1
        elif r["type"] == "vehicle breakdown":
            # B: the breakdown is reported, the trip is re-dispatched on another vehicle before departure
            m.incident_tnd += 0.25 * cost  # assumption: a quarter of the cost remains (delay, phone calls, re-plan)
            m.scenario_tnd += 0.25 * cost


def run_A(w: World, c: dict, a: dict) -> Metrics:
    m = Metrics()
    todo = sorted(w.jobs, key=lambda j: j.requested)
    served = {}
    last_drive: dict[str, date] = {}
    for d in DAYS:
        v_free = [v for v in w.vehicles if v.vehicle_id not in off(w.v_off, d)]
        p_free = [p for p in w.people if p.employee_id not in off(w.e_off, d)]
        for j in list(todo):
            if w.steg_day[j.project_id] > d or j.requested > d + timedelta(days=2):
                continue
            veh = next((v for v in v_free if v.payload >= j.weight_kg and v.seats >= 2), None)
            drv = next((p for p in p_free if p.is_driver and (veh and (veh.type != "truck" or "C" in p.licence))), None)
            if not veh or not drv:
                continue
            crew = [drv] + [p for p in p_free if p is not drv][: min(3, veh.seats) - 1]
            if last_drive.get(drv.employee_id) == d - timedelta(days=1):  # back late yesterday, out at 08:00 today
                m.rest_violations += 1
            last_drive[drv.employee_id] = d
            km = route_km([j])
            hours = km / c["speed_kmh"] + (2 * c["ferry_minutes"] / 60 if j.island else 0) + j.install_hours
            _, fuel, labor = trip_cost(km, hours, len(crew), veh, c, j.island)
            m.km += km; m.fuel_tnd += fuel; m.labor_tnd += labor + (c["ferry_cost_tnd"] if j.island else 0); m.trips += 1
            errors(m, w, j, km, veh, len(crew), c, 1.0, a)
            served[j.project_id] = d
            if d > j.requested:
                m.late_projects += 1  # reported as a count; no penalty in either total
            v_free.remove(veh)
            for p in crew:
                p_free.remove(p)
            todo.remove(j)
    m.unserved = len(todo)
    scenario_incidents(m, served, "A", c, a)
    return m


def run_B(w: World, c: dict, a: dict) -> Metrics:
    m = Metrics()
    todo = {j.project_id: j for j in w.jobs}
    deferred_count: dict[str, int] = {}
    last_return: dict[str, datetime] = {}
    served = {}
    for d in DAYS:
        cand = [j for j in todo.values() if w.steg_day[j.project_id] <= d and j.requested <= d + timedelta(days=2)]
        if not cand:
            continue
        # M2-style priority: 100% paid first, then urgency, then distance (R10)
        cand.sort(key=lambda j: (-w.payment[j.project_id], j.requested, route_km([j])))
        force = {j.project_id for j in cand if deferred_count.get(j.project_id, 0) >= 2}
        cc = dict(c)
        if force:
            cc["workday_hours"] = 24  # manager accepts an overnight trip for a far project (A does the same)
        veh = [v for v in w.vehicles if v.vehicle_id not in off(w.v_off, d)]
        ppl = [Person(p.employee_id, p.name, p.is_driver, p.licence, p.electrician, last_return.get(p.employee_id))
               for p in w.people if p.employee_id not in off(w.e_off, d)]
        plan = plan_day(d, cand, veh, ppl, cc, force)
        for asg in plan.assignments:
            vv = next(v for v in veh if v.vehicle_id == asg.vehicle_id)
            m.km += asg.km; m.fuel_tnd += asg.cost_parts["fuel"]; m.labor_tnd += asg.cost_parts["labor"] + asg.cost_parts["ferry"]
            m.trips += 1; m.joined_trips += len(asg.project_ids) == 2
            last_return[asg.driver] = asg.returns
            for pid in asg.project_ids:
                j = todo.pop(pid)
                served[pid] = d
                errors(m, w, j, asg.km / len(asg.project_ids), vv, len(asg.crew), c, a["b_residual"], a)
                if d > j.requested:
                    m.late_projects += 1
        for pid in plan.deferred:
            deferred_count[pid] = deferred_count.get(pid, 0) + 1
    m.unserved = len(todo)
    scenario_incidents(m, served, "B", c, a)
    return m


FIELDS = ["km", "fuel_tnd", "labor_tnd", "idle_crew_h", "late_projects", "unserved", "wrong_picks", "kit_errors",
          "incident_tnd", "scenario_tnd", "rest_violations", "trips", "joined_trips", "total_tnd", "total_wo_scenario_tnd"]


def experiment(seeds: int, c: dict, a: dict):
    out = []
    for s in range(seeds):
        w = build_world(s)
        mA = run_A(w, c, a)
        w = build_world(s)  # same world, fresh event stream
        mB = run_B(w, c, a)
        for pol, mm in (("A", mA), ("B", mB)):
            out.append({"seed": s, "policy": pol, **{f: round(getattr(mm, f), 2) for f in FIELDS}})
    return out


def summarise(res):
    summ = []
    for f in FIELDS:
        row = {"metric": f}
        for pol in ("A", "B"):
            v = [r[f] for r in res if r["policy"] == pol]
            v_sorted = sorted(v)
            row[f"{pol}_mean"] = round(st.mean(v), 2)
            row[f"{pol}_sd"] = round(st.pstdev(v), 2)
            row[f"{pol}_p5"] = v_sorted[int(0.05 * (len(v) - 1))]
            row[f"{pol}_p95"] = v_sorted[int(0.95 * (len(v) - 1))]
        row["diff_mean"] = round(row["B_mean"] - row["A_mean"], 2)
        summ.append(row)
    return summ


def write_csv(path, rows_):
    with open(path, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows_[0]))
        w.writeheader()
        w.writerows(rows_)


def charts(res, summ):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 10, "axes.spines.top": False, "axes.spines.right": False})
    ink, a_col, b_col = "#1B1F23", "#8C8F93", "#0B7A3E"
    by = {r["metric"]: r for r in summ}
    tA, tB = by["total_tnd"]["A_mean"], by["total_tnd"]["B_mean"]
    fig, ax = plt.subplots(figsize=(7, 2.6))
    for i, (pol, col) in enumerate((("A manual", a_col), ("B engines", b_col))):
        key = "A" if i == 0 else "B"
        mean, p5, p95 = by["total_tnd"][f"{key}_mean"], by["total_tnd"][f"{key}_p5"], by["total_tnd"][f"{key}_p95"]
        ax.barh(i, mean, color=col, height=0.55)
        ax.plot([p5, p95], [i, i], color=ink, lw=1.2)
        ax.text(p95 + max(tA, tB) * 0.01, i, f"{mean:,.0f} TND".replace(",", " "), va="center", color=ink)
    ax.set_yticks([0, 1], ["A manual", "B engines"]); ax.invert_yaxis(); ax.set_xlim(0, max(tA, tB) * 1.25)
    ax.set_xlabel("Total cost for December, TND (bar: mean of seeds, line: 5th–95th percentile)")
    ax.set_title(f"Simulated: B costs {abs(tA - tB) / tA * 100:.0f}% {'less' if tB < tA else 'more'} than A over December", loc="left", fontsize=11)
    fig.tight_layout(); fig.savefig(OUT / "total_cost.png", dpi=160); plt.close(fig)

    metrics = [("km", "Kilometres"), ("idle_crew_h", "Idle crew hours"), ("wrong_picks", "Wrong picks"),
               ("kit_errors", "Kit errors"), ("incident_tnd", "Incident cost, TND"), ("late_projects", "Late projects")]
    fig, axes = plt.subplots(2, 3, figsize=(9, 4.6))
    for ax, (k, lab) in zip(axes.flat, metrics):
        a_, b_ = by[k]["A_mean"], by[k]["B_mean"]
        ax.bar([0, 1], [a_, b_], color=[a_col, b_col], width=0.6)
        for x, v in ((0, a_), (1, b_)):
            ax.text(x, v, f"{v:,.1f}".replace(",", " "), ha="center", va="bottom", fontsize=9, color=ink)
        ax.set_xticks([0, 1], ["A", "B"]); ax.set_title(lab, loc="left", fontsize=10); ax.set_ylim(0, max(a_, b_, 0.1) * 1.25)
    fig.suptitle("Simulated December, mean of seeds (A manual, B engines)", x=0.01, ha="left", fontsize=11)
    fig.tight_layout(); fig.savefig(OUT / "metrics.png", dpi=160); plt.close(fig)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seeds", type=int, default=100)
    ap.add_argument("--sens-seeds", type=int, default=30)
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    c = {k: float(v[0]) for k, v in DEFAULTS.items()}
    a = dict(ASSUMPTIONS)
    res = experiment(args.seeds, c, a)
    summ = summarise(res)
    write_csv(OUT / "results_by_seed.csv", res)
    write_csv(OUT / "summary.csv", summ)

    sens = []
    for label, cmod, amod in [
        ("baseline", {}, {}), ("wrong pick 1%", {}, {"wrong_pick_prob": 0.01}), ("wrong pick 5%", {}, {"wrong_pick_prob": 0.05}),
        ("fuel price -20%", {"fuel_price_tnd_l": c["fuel_price_tnd_l"] * 0.8}, {}),
        ("fuel price +20%", {"fuel_price_tnd_l": c["fuel_price_tnd_l"] * 1.2}, {}),
        ("B residual 30%", {}, {"b_residual": 0.30}), ("join detour 15 km", {"join_max_detour_km": 15}, {}),
    ]:
        r2 = experiment(args.sens_seeds, {**c, **cmod}, {**a, **amod})
        s2 = {x["metric"]: x for x in summarise(r2)}
        sens.append({"case": label, "A_total": s2["total_tnd"]["A_mean"], "B_total": s2["total_tnd"]["B_mean"],
                     "saving_tnd": round(s2["total_tnd"]["A_mean"] - s2["total_tnd"]["B_mean"], 0),
                     "saving_pct": round((s2["total_tnd"]["A_mean"] - s2["total_tnd"]["B_mean"]) / s2["total_tnd"]["A_mean"] * 100, 1),
                     "A_wrong_picks": s2["wrong_picks"]["A_mean"], "B_wrong_picks": s2["wrong_picks"]["B_mean"]})
    write_csv(OUT / "sensitivity.csv", sens)
    charts(res, summ)
    print(f"{args.seeds} seeds done. Outputs in {OUT.relative_to(ROOT)}")
    for r in summ:
        print(f"  {r['metric']:16s} A {r['A_mean']:>10} ±{r['A_sd']:<8}  B {r['B_mean']:>10} ±{r['B_sd']:<8}")
    for r in sens:
        print(f"  {r['case']:20s} saving {r['saving_tnd']:>7} TND ({r['saving_pct']}%)")


if __name__ == "__main__":
    t0 = datetime.now()
    main()
    print("time", datetime.now() - t0)
