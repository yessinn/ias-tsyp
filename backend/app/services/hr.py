"""People (HR): timed commitments recorded by the app, punctuality score (M11), bonus / warning rules and awards.

Commitments come from real actions: crew departure vs planned departure, before photo vs arrival (30 min rule),
engineer's survey vs planned visit, warehouse cart approval vs creation. HR approves bonuses; finance is told.
"""
from datetime import timedelta

from sqlmodel import Session, select

from .. import constants
from .. import models as m
from ..engines import m11_people as m11
from .bus import notify

KIND_LABEL = {"departure": "Departure from the warehouse", "before_photo": "Before photo within 30 min of arrival",
              "site_visit": "Site visit at the planned time", "cart_pick": "Cart prepared in time"}
SCOPE_ROLES = {"crew": {"crew"}, "tech_eng": {"tech_eng"}, "warehouse": {"wh1", "wh2"},
               "all": {"crew", "tech_eng", "wh1", "wh2"}}
DEFAULT_RULES = [
    dict(name="5 on time in a row", kind="streak", count=5, amount_tnd=50),
    dict(name="Punctual month (95% or more)", kind="rate", count=8, threshold_pct=95, amount_tnd=100),
    dict(name="3 late in a month: talk with the employee", kind="late_count", count=3, amount_tnd=0),
]


def ensure_rules(s: Session) -> None:
    if not s.exec(select(m.HrRule)).first():
        for r in DEFAULT_RULES:
            s.add(m.HrRule(created_by="system", **r))
        s.flush()


def record(s: Session, employee_id: str, kind: str, ref: str, planned, actual, margin_min: float | None = None,
           evaluate_now: bool = True) -> m.TimeRecord:
    c = constants.get_all(s)
    margin = c["hr_grace_min"] if margin_min is None else margin_min
    late = (actual - planned).total_seconds() / 60 - margin
    r = m.TimeRecord(employee_id=employee_id, kind=kind, ref=ref, planned_at=planned, actual_at=actual,
                     late_min=round(max(late, 0), 1), on_time=late <= 0)
    s.add(r)
    s.flush()
    if evaluate_now:
        evaluate(s)
    return r


def _recs(rows) -> list[m11.Rec]:
    return [m11.Rec(r.id, r.actual_at, r.on_time, r.late_min) for r in rows]


def records_of(s: Session, eid: str, days: float | None = None):
    q = select(m.TimeRecord).where(m.TimeRecord.employee_id == eid)
    if days:
        q = q.where(m.TimeRecord.actual_at >= m.utcnow() - timedelta(days=days))
    return s.exec(q.order_by(m.TimeRecord.actual_at)).all()


def people(s: Session) -> list[m.Employee]:
    roles = SCOPE_ROLES["all"]
    return [e for e in s.exec(select(m.Employee).where(m.Employee.status == "active")).all() if e.app_role in roles]


def team(e: m.Employee) -> str:
    return {"crew": "crew", "tech_eng": "tech_eng", "wh1": "warehouse", "wh2": "warehouse"}.get(e.app_role, "other")


def metrics(s: Session, e: m.Employee) -> dict:
    c = constants.get_all(s)
    rows = records_of(s, e.employee_id, c["window_days"])
    sc = m11.score(_recs(rows), c)
    return {"employee_id": e.employee_id, "name": e.name, "role": e.role, "team": team(e), **sc,
            "last": [{"on_time": r.on_time, "late_min": r.late_min, "kind": r.kind, "at": r.actual_at} for r in rows[-10:]]}


def evaluate(s: Session, notify_hr: bool = True) -> list[m.HrAward]:
    """Apply every active rule to every employee; new awards are proposed to HR. Idempotent."""
    ensure_rules(s)
    now = m.utcnow()
    have = set(s.exec(select(m.HrAward.key)).all())
    made = []
    rules = s.exec(select(m.HrRule).where(m.HrRule.active == True)).all()  # noqa: E712
    for e in people(s):
        rows = records_of(s, e.employee_id)
        recs = _recs(rows)
        for rule in rules:
            if e.app_role not in SCOPE_ROLES.get(rule.scope, set()):
                continue
            since = rule.created_at - timedelta(days=60)  # a new rule looks back two months at most
            for a in m11.awards(rule.model_dump(), recs, now):
                key = f"{a['key']}:{e.employee_id}"
                if key in have or a["at"] < since:
                    continue
                aw = m.HrAward(employee_id=e.employee_id, rule_id=rule.id, key=key, kind="warning" if rule.kind == "late_count" else "bonus",
                               amount_tnd=rule.amount_tnd, reason=a["reason"], created_at=now)
                s.add(aw)
                have.add(key)
                made.append((aw, e, rule))
    s.flush()
    if made and notify_hr:
        if len(made) == 1:
            aw, e, rule = made[0]
            title = f"{'Bonus' if aw.kind == 'bonus' else 'Warning'} to review: {e.name}"
            body = f"{rule.name}. {aw.reason}" + (f" {aw.amount_tnd:.0f} TND." if aw.amount_tnd else "")
        else:
            title, body = f"{len(made)} bonuses and warnings to review", ", ".join(sorted({e.name for _, e, _ in made}))[:140]
        notify(s, title, body, to_role="hr", link="/hr?tab=awards")
    return [a for a, _, _ in made]


def decide(s: Session, aw: m.HrAward, user: m.Employee, approve: bool) -> m.HrAward:
    from ..state_machine import TransitionError
    if aw.status != "proposed":
        raise TransitionError("This decision was already taken.")
    aw.status, aw.decided_by, aw.decided_at = ("approved" if approve else "rejected"), user.employee_id, m.utcnow()
    e = s.get(m.Employee, aw.employee_id)
    if approve and aw.kind == "bonus" and aw.amount_tnd:
        notify(s, f"Bonus approved: {e.name}, {aw.amount_tnd:.0f} TND", f"{aw.reason} To pay with the next payroll.", to_role="finance",
               link="/finance")
    if approve:
        notify(s, f"{'Bonus' if aw.kind == 'bonus' else 'Note from HR'}: {aw.reason}",
               f"{aw.amount_tnd:.0f} TND with your next salary. Thank you!" if aw.kind == "bonus" and aw.amount_tnd else "HR will talk with you.",
               to_user=e.employee_id, link="")
    return aw
