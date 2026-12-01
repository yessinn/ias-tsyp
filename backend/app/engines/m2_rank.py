"""M2 Ranking (rule R10). Score 0..1 = weighted sum of five parts, each 0..1, each explained.

  crew       share of field staff available on the launch date (0 if no electrician or no driver)
  distance   1 - km / distance_ref_km          (closer = higher)
  payment    payment_pct / 100                 (100% paid first = 1, 50% = 0.5)
  stock      min over kit lines of stock / needed, capped at 1
  urgency    1 - days_to_requested / urgency_ref_days   (overdue = 1)
STEG-pending projects are excluded (rule R11) with that reason.
"""
from dataclasses import dataclass, field
from datetime import date


@dataclass
class Ranked:
    project_id: str
    score: float
    parts: dict[str, float] = field(default_factory=dict)
    reasons: dict[str, str] = field(default_factory=dict)
    excluded: str | None = None


def field_availability(day: date, employees, unavailable) -> tuple[float, str]:
    """employees: list of crew Employee; unavailable: list of (employee_id, date_from, date_to)."""
    off = {e for e, a, b in unavailable if a <= day <= b}
    avail = [e for e in employees if e.employee_id not in off]
    elec = sum(e.electrician_certified for e in avail)
    drv = sum(e.is_driver for e in avail)
    if not elec or not drv:
        return 0.0, f"No {'electrician' if not elec else 'driver'} available on {day:%a %d %b}."
    share = len(avail) / max(1, len(employees))
    return share, f"{len(avail)}/{len(employees)} field staff free on {day:%a %d %b} ({elec} electrician, {drv} drivers)."


def rank(projects, lines_by_project: dict[str, dict[str, int]], stock: dict[str, int], employees, unavailable,
         c: dict[str, float], today: date) -> list[Ranked]:
    w = {"crew": c["w_crew"], "distance": c["w_distance"], "payment": c["w_payment"], "stock": c["w_stock"],
         "urgency": c["w_urgency"]}
    out = []
    for p in projects:
        if p.steg_status != "approved":
            out.append(Ranked(p.project_id, 0.0, excluded="STEG approval pending (R11): cannot be launched."))
            continue
        day = p.launch_date or p.requested_date or today
        parts, why = {}, {}
        parts["crew"], why["crew"] = field_availability(day, employees, unavailable)
        km = p.est_road_km_from_W1
        parts["distance"] = max(0.0, 1 - km / c["distance_ref_km"])
        why["distance"] = f"{km:.0f} km from W1."
        parts["payment"] = p.payment_pct / 100
        why["payment"] = f"{p.payment_pct}% paid up front."
        ratios = {s: min(1.0, stock.get(s, 0) / q) for s, q in lines_by_project[p.project_id].items() if q > 0}
        worst = min(ratios, key=ratios.get) if ratios else None
        parts["stock"] = ratios[worst] if worst else 0.0
        why["stock"] = "All kit lines in stock." if parts["stock"] >= 1 else \
            f"Short on {worst}: {stock.get(worst, 0)} in stock for {lines_by_project[p.project_id][worst]} needed."
        days = ((p.requested_date or day) - today).days
        parts["urgency"] = 1.0 if days <= 0 else max(0.0, 1 - days / c["urgency_ref_days"])
        why["urgency"] = "Requested date passed." if days <= 0 else f"Requested in {days} days."
        score = sum(w[k] * parts[k] for k in w) / max(1e-9, sum(w.values()))
        out.append(Ranked(p.project_id, round(score, 3), {k: round(v, 3) for k, v in parts.items()}, why))
    out.sort(key=lambda r: (r.excluded is not None, -r.score))
    return out
