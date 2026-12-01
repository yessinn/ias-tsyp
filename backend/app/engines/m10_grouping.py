"""M10 regional grouping: far projects are installed alone only when fully paid, otherwise together.

Rules (constants on the admin page):
  regional      road distance from W1 > regional_km_from_w1 (100 km)
  < group_min_pct (50 %) validated      blocked for payment, never grouped
  STEG not approved                     administrative hold
  stock missing for the kit             waiting for stock
  100 %                                 independent: ready for planning alone (may still lead a group)
  50-99 %                               waits for a group: >= 1 fully paid project within group_radius_km
                                        (straight line, haversine; road km shown separately)
A group is proposed when it unblocks at least one partly paid project; the PM approves it.
Nothing is specific to a town: candidates are compared pairwise.
"""
from dataclasses import dataclass, field
from math import asin, cos, radians, sin, sqrt


def straight_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    la1, lo1, la2, lo2 = map(radians, (a[0], a[1], b[0], b[1]))
    h = sin((la2 - la1) / 2) ** 2 + cos(la1) * cos(la2) * sin((lo2 - lo1) / 2) ** 2
    return 2 * 6371 * asin(sqrt(h))


@dataclass
class Cand:
    project_id: str
    town: str
    lat: float
    lon: float
    paid_pct: int
    road_km: float
    steg_ok: bool
    stock_ok: bool
    group: str | None = None  # current proposed/approved group
    group_status: str | None = None


@dataclass
class Status:
    key: str  # local | blocked_payment | admin_hold | stock | waiting_group | group_proposed | grouped | independent
    label: str
    reason: str
    responsible: str
    action: str
    nearby: list[dict] = field(default_factory=list)


def classify(x: Cand, others: list[Cand], c: dict) -> Status:
    if x.road_km <= c["regional_km_from_w1"]:
        return Status("local", "Local project", f"{x.road_km:.0f} km from W1: planned from Sfax as usual.", "Project manager", "Plan the launch date.")
    near = sorted(({"project_id": o.project_id, "town": o.town, "km": round(straight_km((x.lat, x.lon), (o.lat, o.lon))),
                    "paid_pct": o.paid_pct} for o in others if o.project_id != x.project_id), key=lambda d: d["km"])
    near = [n for n in near if n["km"] <= c["group_radius_km"] * 1.5][:5]
    if x.paid_pct < c["group_min_pct"]:
        return Status("blocked_payment", "Pending payment",
                      f"Validated payment {x.paid_pct}% is below {c['group_min_pct']:.0f}%: a regional project needs {c['group_min_pct']:.0f}% to be grouped and 100% to go alone.",
                      "Finance", "Record and validate a client payment.", near)
    if not x.steg_ok:
        return Status("admin_hold", "Administrative hold", "STEG approval pending (R11).", "Project manager", "Complete the STEG file.", near)
    if not x.stock_ok:
        return Status("stock", "Waiting for stock", "Kit lines not available after reservations.", "Purchasing", "Order the missing items.", near)
    if x.group_status == "approved":
        return Status("grouped", "Regional group approved", f"Installed with group {x.group}; materials reserved.", "Project manager", "Plan the shared trip.", near)
    if x.group_status == "proposed":
        return Status("group_proposed", "Regional group proposed", f"Group {x.group} waits for the PM's approval.", "Project manager", "Approve or reject the group.", near)
    if x.paid_pct >= 100:
        return Status("independent", "Ready for planning", f"{x.road_km:.0f} km from W1, fully paid: can be installed alone.", "Project manager", "Plan the launch date.", near)
    return Status("waiting_group", "Pending regional grouping",
                  f"Waiting for another eligible project within a {c['group_radius_km']:.0f} km radius. Installation planning will be "
                  f"reconsidered when the regional grouping conditions are satisfied.", "Project manager", "No action: the engine proposes a group automatically.", near)


def propose(cands: list[Cand], c: dict) -> list[dict]:
    """New groups: a fully paid eligible project + the partly paid eligible projects around it."""
    ok = [x for x in cands if x.road_km > c["regional_km_from_w1"] and x.paid_pct >= c["group_min_pct"]
          and x.steg_ok and x.stock_ok and not x.group]
    taken: set[str] = set()
    out = []
    leaders = sorted((x for x in ok if x.paid_pct >= 100), key=lambda x: x.project_id)
    for lead in leaders:
        if lead.project_id in taken:
            continue
        mates = []
        for x in sorted(ok, key=lambda y: straight_km((lead.lat, lead.lon), (y.lat, y.lon))):
            if x.project_id == lead.project_id or x.project_id in taken or x.paid_pct >= 100:
                continue
            d = straight_km((lead.lat, lead.lon), (x.lat, x.lon))
            if d <= c["group_radius_km"]:
                mates.append((x, round(d, 1)))
        if not mates:
            continue  # nothing to unblock: the fully paid project goes alone
        members = [(lead, 0.0)] + mates
        taken |= {m.project_id for m, _ in members}
        out.append({"members": [(m.project_id, d) for m, d in members], "reasons": [
            f"{lead.project_id} ({lead.town}) is fully paid ({lead.paid_pct}%) and {lead.road_km:.0f} km from W1."] + [
            f"{m.project_id} ({m.town}) {m.paid_pct}% paid, {d:.0f} km from {lead.project_id} (radius {c['group_radius_km']:.0f} km)." for m, d in mates] + [
            "All members: STEG approved, kit in stock after reservations."]})
    return out
