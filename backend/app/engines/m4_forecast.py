"""M4 Stock forecast. Pure function. Per SKU:

  level        exponential smoothing (alpha) of daily consumption over the history window
  days_cover   stock / level
  committed    kit lines of planned projects not yet picked, by launch (or requested) date
  forecast_7d  max(level x 7, committed in the next 7 days)
  reorder      max(0, demand over lead time + review_days + safety stock - stock - incoming),
               safety = level x safety_days
  latest_order the first project date at which projected stock would go below zero, minus lead time
               (if no project triggers it: the day stock reaches the safety level at the current rate,
               minus lead time)
  rising       consumption of the last 14 days > rising_threshold x the average 14 days of the 8 weeks
               before, and at least 7 units (avoids flagging noise on slow items)
"""
import math
from dataclasses import dataclass, field
from datetime import date, timedelta


@dataclass
class Forecast:
    sku: str
    stock: int
    level_per_day: float
    days_cover: float | None
    forecast_7d: int
    committed_7d: int
    incoming: int
    safety: int
    reorder_qty: int
    latest_order_date: date | None
    shortage_project: str | None
    rising: bool
    risk: str  # ok | risk | blocked
    reasons: list[str] = field(default_factory=list)


def smooth(series: list[float], alpha: float) -> float:
    if not series:
        return 0.0
    lvl = sum(series[:7]) / min(7, len(series))
    for x in series:
        lvl = alpha * x + (1 - alpha) * lvl
    return lvl


def forecast_sku(sku: str, stock: int, lead_days: int, daily: list[float], committed: list[tuple[date, int, str]],
                 incoming: list[tuple[date, int]], c: dict, today: date) -> Forecast:
    lvl = smooth(daily, c["forecast_alpha"])
    safety = math.ceil(lvl * c["safety_days"])
    in7 = today + timedelta(days=7)
    window_end = today + timedelta(days=lead_days + int(c["review_days"]))
    committed_7d = sum(q for d, q, _ in committed if d <= in7)
    committed_win = sum(q for d, q, _ in committed if d <= window_end)
    incoming_qty = sum(q for _, q in incoming)
    f7 = math.ceil(max(lvl * 7, committed_7d))
    demand_win = max(lvl * (lead_days + c["review_days"]), committed_win)
    reorder = max(0, math.ceil(demand_win + safety - stock - incoming_qty))

    # projected stock along the committed project dates
    latest, short_pid, run = None, None, stock
    events = sorted([(d, -q, pid) for d, q, pid in committed] + [(d, q, "PO") for d, q in incoming])
    for d, q, pid in events:
        run += q
        if run < 0 and pid != "PO":
            latest, short_pid = d - timedelta(days=lead_days), pid
            break
    if latest is None and lvl > 0:
        days_to_safety = max(0.0, (stock + incoming_qty - safety) / lvl)
        latest = today + timedelta(days=int(days_to_safety)) - timedelta(days=lead_days)

    rising = False
    if len(daily) >= 70:
        last, base = sum(daily[-14:]), sum(daily[-70:-14]) / 4
        rising = base > 0 and last >= 7 and last > c["rising_threshold"] * base

    reasons = []
    if short_pid:
        reasons.append(f"Stock runs out at project {short_pid}. Order by {latest:%a %d %b} (lead time {lead_days} d).")
    if rising:
        reasons.append("Demand rising: last 14 days well above the usual 14 days.")
    risk = "ok"
    if latest and latest <= today:
        risk = "blocked"
        reasons.insert(0, f"Latest order date {latest:%a %d %b} is today or passed. Order now.")
    elif latest and latest <= today + timedelta(days=7) or reorder > 0:
        risk = "risk"
    return Forecast(sku, stock, round(lvl, 2), round(stock / lvl, 1) if lvl > 0 else None, f7, committed_7d,
                    incoming_qty, safety, reorder, latest, short_pid, rising, risk, reasons)
