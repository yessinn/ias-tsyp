"""Finance: payments to validate, balances per project, payment history."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from .. import models as m
from ..auth import require
from ..db import get_session
from ..services import finance as fin

router = APIRouter(prefix="/api", tags=["finance"])
FIN = Depends(require("finance", "pm"))


def view(s: Session, x: m.Payment) -> dict:
    p = s.get(m.Project, x.project_id)
    c = s.get(m.Client, p.client_id) if p else None
    return {**x.model_dump(), "client_name": c.client_name if c else "", "town": p.town if p else ""}


@router.get("/finance/payments", dependencies=[FIN])
def payments(status: str | None = None, project_id: str | None = None, s: Session = Depends(get_session)):
    q = select(m.Payment).order_by(m.Payment.received_at.desc())
    if status:
        q = q.where(m.Payment.status == status)
    if project_id:
        q = q.where(m.Payment.project_id == project_id)
    return [view(s, x) for x in s.exec(q.limit(300)).all()]


@router.get("/finance/balances", dependencies=[FIN])
def balances(s: Session = Depends(get_session)):
    out = []
    for p in s.exec(select(m.Project).where(m.Project.state.not_in(["ARCHIVED"]))).all():  # type: ignore[attr-defined]
        t = fin.totals(s, p)
        if t["outstanding_tnd"] > 0 or t["pending_tnd"] > 0:
            c = s.get(m.Client, p.client_id)
            out.append({"project_id": p.project_id, "client_name": c.client_name, "town": p.town, "state": p.state, **t})
    return sorted(out, key=lambda x: -x["outstanding_tnd"])


class PaymentIn(BaseModel):
    project_id: str = Field(pattern=r"^A\d{5}$")
    amount_tnd: float = Field(gt=0, le=1_000_000)
    kind: str = "balance"
    method: str = "transfer"
    reference: str = Field("", max_length=60)
    note: str = Field("", max_length=200)


@router.post("/finance/payments", status_code=201)
def record(body: PaymentIn, user: m.Employee = Depends(require("finance", "pm")), s: Session = Depends(get_session)):
    p = s.get(m.Project, body.project_id)
    if not p:
        raise HTTPException(404, "Project not found.")
    x = fin.record(s, p, user.employee_id, body.amount_tnd, body.kind, body.method, body.reference, body.note)
    s.commit()
    return view(s, x)


@router.post("/finance/payments/{pid}/validate")
def validate(pid: int, user: m.Employee = Depends(require("finance")), s: Session = Depends(get_session)):
    x = s.get(m.Payment, pid)
    if not x:
        raise HTTPException(404, "Payment not found.")
    fin.validate(s, x, user)
    s.commit()
    return view(s, x)


class RejectIn(BaseModel):
    note: str = Field(min_length=3, max_length=200)


@router.post("/finance/payments/{pid}/reject")
def reject(pid: int, body: RejectIn, user: m.Employee = Depends(require("finance")), s: Session = Depends(get_session)):
    x = s.get(m.Payment, pid)
    if not x:
        raise HTTPException(404, "Payment not found.")
    fin.reject(s, x, user, body.note)
    s.commit()
    return view(s, x)
