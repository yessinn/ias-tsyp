"""People (HR): punctuality score per employee, rules, bonuses and warnings to approve."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from .. import constants
from .. import models as m
from ..auth import current_user, require
from ..db import get_session
from ..services import hr

router = APIRouter(prefix="/api", tags=["hr"])
HR = Depends(require("hr", "admin"))


def award_view(s: Session, a: m.HrAward) -> dict:
    e, r = s.get(m.Employee, a.employee_id), s.get(m.HrRule, a.rule_id)
    return {**a.model_dump(), "name": e.name if e else a.employee_id, "role": e.role if e else "", "rule": r.name if r else ""}


@router.get("/hr/overview", dependencies=[HR])
def overview(s: Session = Depends(get_session)):
    rows = [hr.metrics(s, e) for e in hr.people(s)]
    rows.sort(key=lambda x: (-(x["score"] if x["score"] is not None else -1), -x["streak"]))
    scored = [x for x in rows if x["records"]]
    total = sum(x["records"] for x in scored)
    awards = s.exec(select(m.HrAward)).all()
    month = f"{m.utcnow():%Y-%m}"
    return {"people": rows,
            "stats": {"on_time_pct": round(100 * sum(x["on_time"] for x in scored) / total) if total else None,
                      "to_review": sum(a.status == "proposed" for a in awards),
                      "bonus_month_tnd": sum(a.amount_tnd for a in awards if a.status == "approved" and a.kind == "bonus" and f"{a.decided_at:%Y-%m}" == month),
                      "on_streak": sum(x["streak"] >= 5 for x in scored)}}


@router.get("/hr/employees/{eid}", dependencies=[HR])
def employee(eid: str, s: Session = Depends(get_session)):
    e = s.get(m.Employee, eid)
    if not e:
        raise HTTPException(404, "Unknown employee.")
    c = constants.get_all(s)
    recs = hr.records_of(s, eid, c["window_days"])
    aw = s.exec(select(m.HrAward).where(m.HrAward.employee_id == eid).order_by(m.HrAward.created_at.desc())).all()
    return {**hr.metrics(s, e), "records": [{**r.model_dump(), "label": hr.KIND_LABEL.get(r.kind, r.kind)} for r in reversed(recs)],
            "awards": [award_view(s, a) for a in aw]}


@router.get("/hr/awards", dependencies=[HR])
def awards(status: str | None = None, s: Session = Depends(get_session)):
    q = select(m.HrAward).order_by(m.HrAward.created_at.desc())
    if status:
        q = q.where(m.HrAward.status == status)
    return [award_view(s, a) for a in s.exec(q.limit(300)).all()]


@router.post("/hr/awards/{aid}/{decision}")
def decide(aid: int, decision: str, user: m.Employee = HR, s: Session = Depends(get_session)):
    a = s.get(m.HrAward, aid)
    if not a or decision not in ("approve", "reject"):
        raise HTTPException(404, "Unknown award.")
    hr.decide(s, a, user, decision == "approve")
    s.commit()
    return award_view(s, a)


@router.get("/hr/rules", dependencies=[HR])
def rules(s: Session = Depends(get_session)):
    hr.ensure_rules(s)
    s.commit()
    out = []
    for r in s.exec(select(m.HrRule).order_by(m.HrRule.id)).all():
        aw = s.exec(select(m.HrAward).where(m.HrAward.rule_id == r.id)).all()
        out.append({**r.model_dump(), "awards": len(aw), "paid_tnd": sum(a.amount_tnd for a in aw if a.status == "approved")})
    return out


class RuleIn(BaseModel):
    name: str = Field(min_length=3, max_length=80)
    kind: str = Field(pattern="^(streak|rate|late_count)$")
    count: int = Field(ge=1, le=100)
    threshold_pct: float = Field(0, ge=0, le=100)
    amount_tnd: float = Field(0, ge=0, le=5000)
    scope: str = Field("all", pattern="^(all|crew|tech_eng|warehouse)$")


@router.post("/hr/rules")
def add_rule(body: RuleIn, user: m.Employee = HR, s: Session = Depends(get_session)):
    r = m.HrRule(**body.model_dump(), created_by=user.employee_id)
    if r.kind == "late_count":
        r.amount_tnd = 0
    s.add(r)
    s.flush()
    made = hr.evaluate(s, notify_hr=False)
    s.commit()
    return {"rule": r.model_dump(), "new_awards": len(made)}


class RulePatch(BaseModel):
    active: bool


@router.patch("/hr/rules/{rid}")
def patch_rule(rid: int, body: RulePatch, user: m.Employee = HR, s: Session = Depends(get_session)):
    r = s.get(m.HrRule, rid)
    if not r:
        raise HTTPException(404, "Unknown rule.")
    r.active = body.active
    made = hr.evaluate(s, notify_hr=False) if r.active else []
    s.commit()
    return {"rule": r.model_dump(), "new_awards": len(made)}


@router.get("/hr/me")
def me(user: m.Employee = Depends(current_user), s: Session = Depends(get_session)):
    """Own punctuality, for the employee's own screen."""
    mine = s.exec(select(m.HrAward).where(m.HrAward.employee_id == user.employee_id, m.HrAward.status == "approved",
                                         m.HrAward.kind == "bonus")).all()
    return {**hr.metrics(s, user), "bonus_tnd": sum(a.amount_tnd for a in mine)}
