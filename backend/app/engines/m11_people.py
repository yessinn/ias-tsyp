"""M11 People: punctuality score and bonus / warning rules. Pure functions, no database.

Score (0-100) over the last `window_days`: 100 x share of commitments on time, minus a delay penalty of
1 point per `penalty_min_per_point` minutes of average delay when late (at most `max_delay_penalty` points).
Rules
  streak      every N commitments on time in a row earns the bonus once (a late one restarts the count)
  rate        a finished month with at least N commitments and >= X% on time earns the bonus
  late_count  N late commitments or more in one month: a warning for HR (no amount)
"""
from dataclasses import dataclass
from datetime import datetime


@dataclass
class Rec:
    id: int
    at: datetime
    on_time: bool
    late_min: float


def score(recs: list[Rec], c: dict) -> dict:
    n = len(recs)
    if not n:
        return {"score": None, "records": 0, "on_time": 0, "rate_pct": None, "avg_late_min": 0, "streak": 0, "best_streak": 0,
                "reasons": ["No timed commitment in the period."]}
    ok = sum(r.on_time for r in recs)
    late = [r.late_min for r in recs if not r.on_time]
    avg_late = sum(late) / len(late) if late else 0
    penalty = min(c["max_delay_penalty"], avg_late / c["penalty_min_per_point"]) if late else 0
    rate = ok / n
    streak = best = run = 0
    for r in sorted(recs, key=lambda r: r.at):
        run = run + 1 if r.on_time else 0
        best = max(best, run)
    streak = run
    value = max(0, min(100, round(100 * rate - penalty)))
    reasons = [f"{ok} of {n} on time ({rate * 100:.0f}%)."]
    if late:
        reasons.append(f"Average delay when late: {avg_late:.0f} min, -{penalty:.0f} points.")
    reasons.append(f"Current run: {streak} on time in a row (best {best}).")
    return {"score": value, "records": n, "on_time": ok, "rate_pct": round(rate * 100), "avg_late_min": round(avg_late),
            "streak": streak, "best_streak": best, "reasons": reasons}


def awards(rule: dict, recs: list[Rec], now: datetime) -> list[dict]:
    """Every award this rule gives on these records: {key, at, reason}. The key makes each award unique."""
    out = []
    recs = sorted(recs, key=lambda r: r.at)
    n = max(1, int(rule["count"]))
    if rule["kind"] == "streak":
        run = 0
        for r in recs:
            run = run + 1 if r.on_time else 0
            if run and run % n == 0:
                out.append({"key": f"r{rule['id']}:rec{r.id}", "at": r.at, "reason": f"{n} commitments on time in a row (until {r.at:%d %b})."})
    else:
        months: dict[str, list[Rec]] = {}
        for r in recs:
            months.setdefault(f"{r.at:%Y-%m}", []).append(r)
        for mon, rs in months.items():
            late = sum(not r.on_time for r in rs)
            if rule["kind"] == "rate":
                if mon >= f"{now:%Y-%m}":
                    continue  # only finished months
                pct = 100 * (len(rs) - late) / len(rs)
                if len(rs) >= n and pct >= rule["threshold_pct"]:
                    out.append({"key": f"r{rule['id']}:{mon}", "at": rs[-1].at, "reason": f"{pct:.0f}% on time in {rs[-1].at:%m/%Y} ({len(rs)} commitments)."})
            elif rule["kind"] == "late_count" and late >= n:
                last = [r for r in rs if not r.on_time][n - 1]
                out.append({"key": f"r{rule['id']}:{mon}", "at": last.at, "reason": f"{late} late in {last.at:%m/%Y} (rule: {n} or more)."})
    return out
