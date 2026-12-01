"""M3 Dispatch (OR-Tools CP-SAT). Pure function: plans ONE day; callers chain days for the rest rule.

Trips
  single  W1 -> project -> W1, one crew (size = min(crew_size, seats), >= 2).
  pair    W1 -> p -> q -> W1 in one vehicle, crew split in two sub-crews installing in parallel
          (needs >= 4 seats; the electrician does both electrical connections). Allowed only if the detour is small (R09):
          detour = pair route km - the longer single route km <= join_max_detour_km.
Hard rules
  payload >= kit weight, seats >= crew size (R06); licence C for the truck; one driver per trip;
  >= 1 electrician per (sub-)crew (R08); unavailable people / vehicles excluded; a driver rests
  driver_rest_hours between the return of one trip and the departure of the next (R07);
  trip length (travel + ferry + install) <= workday_hours; a regional trip (project more than regional_km_from_w1 road km
  from W1) may last two workdays with one overnight stay, paid per person (overnight_tnd_person).
Wasteful trips: if cost per kWp > reject_cost_per_kwp the trip is not proposed (project deferred
  with the reason), unless the manager forces it.
Cost = km x fuel l/km x fuel price + crew size x hours x labour rate + days late x penalty + ferry.
"""
import math
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from ortools.sat.python import cp_model

W1 = (34.7569, 10.7150)
SFAX_PORT = (34.7300, 10.7700)      # ferry terminal, Sfax (approximate)
SIDI_YOUSSEF = (34.6540, 11.1520)   # ferry terminal, Kerkennah (approximate)
UNSERVED_PENALTY = 100_000  # serving a feasible project always beats leaving it


def hav(a, b) -> float:
    r = 6371.0
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dp, dl = p2 - p1, math.radians(b[1] - a[1])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def road_km(a, b) -> float:
    return hav(a, b) * 1.3  # same road factor as the seed data (assumption)


@dataclass
class Job:
    project_id: str
    lat: float
    lon: float
    weight_kg: float
    install_hours: float
    kwp: float
    requested: date | None
    island: bool = False  # Kerkennah: ferry
    group: str | None = None  # approved regional group (M10): members may share a trip beyond R09


@dataclass
class Veh:
    vehicle_id: str
    model: str
    type: str
    seats: int
    payload: float
    fuel_l_100: float


@dataclass
class Person:
    employee_id: str
    name: str
    is_driver: bool
    licence: str
    electrician: bool
    last_return: datetime | None = None  # end of their previous trip (rest rule)


@dataclass
class Trip:
    jobs: list[Job]
    km: float
    hours: float
    detour_km: float = 0.0


@dataclass
class Assignment:
    trip_key: str
    project_ids: list[str]
    vehicle_id: str
    crew: list[str]
    driver: str
    km: float
    hours: float
    cost: float
    cost_parts: dict[str, float]
    departure: datetime
    returns: datetime
    reasons: list[str] = field(default_factory=list)


@dataclass
class Plan:
    day: date
    assignments: list[Assignment]
    deferred: dict[str, list[str]]
    status: str


def route_km(stops: list[Job]) -> float:
    """Road km of W1 -> stops -> W1. Island trips: W1 -> Sfax port (ferry) Sidi Youssef -> stops -> back."""
    pts = [(j.lat, j.lon) for j in stops]
    if stops[0].island:
        mainland = 2 * road_km(W1, SFAX_PORT)
        path = [SIDI_YOUSSEF, *pts, SIDI_YOUSSEF]
    else:
        mainland, path = 0.0, [W1, *pts, W1]
    return mainland + sum(road_km(path[i], path[i + 1]) for i in range(len(path) - 1))


def build_trips(jobs: list[Job], c: dict) -> tuple[list[Trip], dict[str, list[str]]]:
    trips, notes = [], {}
    for j in jobs:
        km = route_km([j])
        ferry_h = 2 * c["ferry_minutes"] / 60 if j.island else 0
        trips.append(Trip([j], km, km / c["speed_kmh"] + ferry_h + j.install_hours))
    for i, a in enumerate(jobs):
        for b in jobs[i + 1:]:
            if a.island != b.island:
                continue
            da, db = route_km([a]), route_km([b])
            near, far = (a, b) if da <= db else (b, a)
            km = route_km([near, far])
            detour = km - max(da, db)
            key = f"{a.project_id}+{b.project_id}"
            same_group = a.group is not None and a.group == b.group
            if detour > c["join_max_detour_km"] and not same_group:
                notes.setdefault(a.project_id, []).append(
                    f"Not joined with {b.project_id}: detour {detour:.0f} km > {c['join_max_detour_km']:.0f} km (R09).")
                continue
            ferry_h = 2 * c["ferry_minutes"] / 60 if a.island else 0
            hours = km / c["speed_kmh"] + ferry_h + max(a.install_hours, b.install_hours)
            trips.append(Trip([near, far], km, hours, detour))
            notes.setdefault(key, [])
            if same_group and detour > c["join_max_detour_km"]:
                notes[key].append(f"Regional group {a.group} approved by the manager: shared trip despite a {detour:.0f} km detour.")
    return trips, notes


def regional(t: Trip, c: dict) -> bool:
    """One far project, or the projects of one approved regional group: may take two days."""
    one_place = len(t.jobs) == 1 or (t.jobs[0].group is not None and all(j.group == t.jobs[0].group for j in t.jobs))
    return one_place and t.km / 2 > c.get("regional_km_from_w1", 100)


def overnight(t: Trip, c: dict) -> bool:
    """A regional trip longer than one workday: two days with one night near the site."""
    return t.hours > c["workday_hours"] and regional(t, c)


def max_hours(t: Trip, c: dict) -> float:
    return c["workday_hours"] * (2 if regional(t, c) else 1)


def trip_cost(t: Trip, v: Veh, crew_size: int, c: dict, day: date) -> dict[str, float]:
    fuel = t.km * v.fuel_l_100 / 100 * c["fuel_price_tnd_l"]
    labor = crew_size * t.hours * c["labor_rate_tnd_h"]
    late = sum(max(0, (day - j.requested).days) for j in t.jobs if j.requested) * c["late_penalty_tnd_day"]
    ferry = c["ferry_cost_tnd"] if t.jobs[0].island else 0
    parts = {"fuel": round(fuel, 1), "labor": round(labor, 1), "late": round(late, 1), "ferry": round(ferry, 1)}
    if overnight(t, c):
        parts["overnight"] = round(crew_size * c.get("overnight_tnd_person", 90), 1)
    return parts


def plan_day(day: date, jobs: list[Job], vehicles: list[Veh], people: list[Person], c: dict,
             force: set[str] = frozenset()) -> Plan:
    dep = datetime(day.year, day.month, day.day, int(c["departure_hour"]))
    rest = timedelta(hours=c["driver_rest_hours"])
    deferred: dict[str, list[str]] = {}
    trips, join_notes = build_trips(jobs, c)

    # --- feasible (trip, vehicle) options, with crew size and cost
    options = []  # (trip_idx, veh, size, need_elec, cost_parts)
    for ti, t in enumerate(trips):
        pair = len(t.jobs) == 2
        weight = sum(j.weight_kg for j in t.jobs)
        for v in vehicles:
            size = min(int(c["crew_size"]) * (2 if pair else 1) - (1 if pair else 0), v.seats)
            need_seats = 4 if pair else 2
            if v.payload < weight or v.seats < need_seats or size < need_seats:
                continue
            if t.hours > max_hours(t, c):
                continue
            parts = trip_cost(t, v, size, c, day)
            kwp = sum(j.kwp for j in t.jobs)
            per_kwp = (parts["fuel"] + parts["labor"] + parts["ferry"] + parts.get("overnight", 0)) / kwp
            if per_kwp > c["reject_cost_per_kwp"] and not any(j.project_id in force for j in t.jobs):
                continue
            options.append((ti, v, size, 1, parts))  # R08: at least one electrician per trip

    # --- reasons for projects with no feasible option at all
    for j in jobs:
        single = next(t for t in trips if t.jobs == [j])
        if any(trips[o[0]].jobs == [j] or j in trips[o[0]].jobs for o in options):
            continue
        why = []
        if single.hours > max_hours(single, c):
            why.append(f"Trip takes {single.hours:.1f} h (travel {single.km:.0f} km + install), more than "
                       f"{max_hours(single, c):.0f} h of work. Needs a joined trip later.")
        if not any(v.payload >= j.weight_kg for v in vehicles):
            why.append(f"No free vehicle carries {j.weight_kg:.0f} kg.")
        v0 = min(vehicles, key=lambda v: v.fuel_l_100, default=None)
        if v0 and single.hours <= max_hours(single, c):
            parts = trip_cost(single, v0, 2, c, day)
            per = (parts["fuel"] + parts["labor"] + parts["ferry"] + parts.get("overnight", 0)) / j.kwp
            if per > c["reject_cost_per_kwp"]:
                why.append(f"Wasteful: {per:.0f} TND per kWp > {c['reject_cost_per_kwp']:.0f} limit "
                           f"({single.km:.0f} km round trip for {j.kwp} kWp). Join with a future nearby project "
                           "or override.")
        if not vehicles:
            why.append("No vehicle available on this day.")
        deferred[j.project_id] = why or ["No feasible vehicle and crew combination."]

    m = cp_model.CpModel()
    x = {oi: m.NewBoolVar(f"x{oi}") for oi in range(len(options))}
    eligible_driver = {}
    a, d = {}, {}
    for oi, (ti, v, size, need_elec, parts) in enumerate(options):
        for p in people:
            a[oi, p.employee_id] = m.NewBoolVar("")
            ok_drv = p.is_driver and ("C" in p.licence.split(",") if v.type == "truck" else True) and \
                (p.last_return is None or p.last_return + rest <= dep)
            eligible_driver[oi, p.employee_id] = ok_drv
            d[oi, p.employee_id] = m.NewBoolVar("")
            if not ok_drv:
                m.Add(d[oi, p.employee_id] == 0)
            m.AddImplication(d[oi, p.employee_id], a[oi, p.employee_id])
        m.Add(sum(a[oi, p.employee_id] for p in people) == size * x[oi])
        m.Add(sum(a[oi, p.employee_id] for p in people if p.electrician) >= need_elec * x[oi])
        m.Add(sum(d[oi, p.employee_id] for p in people) == x[oi])
    for v in vehicles:
        m.Add(sum(x[oi] for oi, o in enumerate(options) if o[1].vehicle_id == v.vehicle_id) <= 1)
    for p in people:
        m.Add(sum(a[oi, p.employee_id] for oi in range(len(options))) <= 1)
    served = {}
    for j in jobs:
        served[j.project_id] = sum(x[oi] for oi, o in enumerate(options) if j in trips[o[0]].jobs)
        m.Add(served[j.project_id] <= 1)
    unserved_terms = [UNSERVED_PENALTY * (1 - served[j.project_id]) for j in jobs if j.project_id not in deferred]
    m.Minimize(sum(int(sum(o[4].values()) * 10) * x[oi] for oi, o in enumerate(options)) + sum(unserved_terms))
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 10
    solver.parameters.num_workers = 4
    st = solver.Solve(m)
    status = solver.StatusName(st)

    out = []
    if st in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        for oi, (ti, v, size, need_elec, parts) in enumerate(options):
            if not solver.Value(x[oi]):
                continue
            t = trips[ti]
            crew = [p for p in people if solver.Value(a[oi, p.employee_id])]
            drv = next(p for p in people if solver.Value(d[oi, p.employee_id]))
            weight = sum(j.weight_kg for j in t.jobs)
            reasons = [f"{v.model} ({v.vehicle_id}): payload {v.payload:.0f} kg >= {weight:.0f} kg, "
                       f"{v.seats} seats >= crew of {size} (R06)."]
            elec = [p.name for p in crew if p.electrician]
            reasons.append(f"Driver {drv.name}" + (" (licence C for the truck)" if v.type == "truck" else "") +
                           f"; electrician{'s' if len(elec) > 1 else ''}: {', '.join(elec)} (R08).")
            if drv.last_return:
                reasons.append(f"Driver rested {(dep - drv.last_return).total_seconds() / 3600:.0f} h since the "
                               f"last trip (>= {c['driver_rest_hours']:.0f} h, R07).")
            if len(t.jobs) == 2:
                reasons.append(f"Joined {t.jobs[0].project_id} and {t.jobs[1].project_id}: detour {t.detour_km:.0f} km "
                               f"<= {c['join_max_detour_km']:.0f} km (R09). Two sub-crews install in parallel; "
                               "the electrician connects both sites.")
            if t.jobs[0].island:
                reasons.append(f"Kerkennah ferry: {2 * c['ferry_minutes']:.0f} min and {c['ferry_cost_tnd']:.0f} TND "
                               "added (assumption).")
            if overnight(t, c):
                reasons.append(f"Regional trip of {t.hours:.1f} h: two workdays with one overnight stay near the site "
                               f"({c.get('overnight_tnd_person', 90):.0f} TND per person, assumption).")
            if any(j.project_id in force for j in t.jobs):
                reasons.append("Manager override: proposed despite the cost rule.")
            out.append(Assignment(
                trip_key="+".join(j.project_id for j in t.jobs), project_ids=[j.project_id for j in t.jobs],
                vehicle_id=v.vehicle_id, crew=[p.employee_id for p in crew], driver=drv.employee_id,
                km=round(t.km, 1), hours=round(t.hours, 2), cost=round(sum(parts.values()), 1), cost_parts=parts,
                departure=dep, returns=dep + timedelta(hours=t.hours + (14 if overnight(t, c) else 0)), reasons=reasons))
        served_ids = {pid for asg in out for pid in asg.project_ids}
        for j in jobs:
            if j.project_id not in served_ids and j.project_id not in deferred:
                deferred[j.project_id] = ["No free vehicle, driver or electrician left on this day "
                                          "(all assigned to higher-value trips)."] + join_notes.get(j.project_id, [])
    else:
        for j in jobs:
            deferred.setdefault(j.project_id, [f"Solver status {status}."])
    return Plan(day, out, deferred, status)
