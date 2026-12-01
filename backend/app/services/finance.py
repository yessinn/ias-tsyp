"""Payments: recorded by whoever receives them, validated by finance (not the same person).

A project's payment_pct is derived from validated payments only: round(validated / contract value × 100).
Validation updates the project, informs the PM and re-runs what depends on payment (regional grouping).
"""
from sqlmodel import Session, select

from .. import models as m
from ..state_machine import TransitionError, log
from .bus import notify

KINDS = {"deposit", "balance", "bank_loan", "subsidy", "other"}
METHODS = {"cash", "cheque", "transfer", "card", "bank_loan", "prosol"}


def totals(s: Session, p: m.Project) -> dict:
    rows = s.exec(select(m.Payment).where(m.Payment.project_id == p.project_id)).all()
    validated = round(sum(x.amount_tnd for x in rows if x.status == "validated"), 1)
    pending = round(sum(x.amount_tnd for x in rows if x.status == "pending"), 1)
    contract = round(p.contract_value_tnd or 0, 1)
    return {"contract_tnd": contract, "validated_tnd": validated, "pending_tnd": pending,
            "outstanding_tnd": round(max(contract - validated, 0), 1), "paid_pct": pct(validated, contract)}


def pct(validated: float, contract: float) -> int:
    return 0 if contract <= 0 else min(100, round(validated / contract * 100))


def recompute(s: Session, p: m.Project) -> int:
    s.flush()
    p.payment_pct = totals(s, p)["paid_pct"]
    if p.payment_pct >= 100:
        p.remaining_paid = True
    return p.payment_pct


def record(s: Session, p: m.Project, user_id: str, amount: float, kind: str, method: str, reference: str = "",
           note: str = "", status: str = "pending", notify_finance: bool = True) -> m.Payment:
    if amount <= 0:
        raise TransitionError("The amount must be above zero.", status=422)
    if kind not in KINDS or method not in METHODS:
        raise TransitionError("Unknown payment type or method.", status=422)
    t = totals(s, p)
    if amount > t["contract_tnd"] - t["validated_tnd"] - t["pending_tnd"] + 0.5:
        raise TransitionError(f"More than what is left to pay ({t['contract_tnd'] - t['validated_tnd'] - t['pending_tnd']:.0f} TND).", status=422)
    pay = m.Payment(project_id=p.project_id, amount_tnd=round(amount, 1), kind=kind, method=method, reference=reference.strip()[:60],
                    recorded_by=user_id, status=status, note=note.strip()[:200])
    s.add(pay)
    s.flush()
    log(s, p, "payment_recorded", user_id, f"Payment recorded: {pay.amount_tnd:.0f} TND ({kind}, {method})")
    if notify_finance and status == "pending":
        notify(s, f"Payment to validate: {p.project_id}", f"{pay.amount_tnd:.0f} TND, {method}" + (f", ref. {pay.reference}" if pay.reference else ""),
               to_role="finance", project_id=p.project_id, link=f"/finance?open={pay.id}")
    return pay


def validate(s: Session, pay: m.Payment, user: m.Employee) -> m.Project:
    if pay.status != "pending":
        raise TransitionError("This payment is already processed.")
    if pay.recorded_by == user.employee_id:
        raise TransitionError("Another person must validate a payment you recorded.")
    pay.status, pay.validated_by, pay.validated_at = "validated", user.employee_id, m.utcnow()
    p = s.get(m.Project, pay.project_id)
    before = p.payment_pct
    recompute(s, p)
    log(s, p, "payment_validated", user.employee_id, f"Payment validated: {pay.amount_tnd:.0f} TND. Paid {before}% -> {p.payment_pct}%")
    notify(s, f"Payment validated: {p.project_id}", f"{pay.amount_tnd:.0f} TND, now {p.payment_pct}% paid", to_role="pm", project_id=p.project_id)
    from . import grouping  # payment changes eligibility
    grouping.evaluate(s)
    return p


def reject(s: Session, pay: m.Payment, user: m.Employee, note: str):
    if pay.status != "pending":
        raise TransitionError("This payment is already processed.")
    pay.status, pay.validated_by, pay.validated_at, pay.note = "rejected", user.employee_id, m.utcnow(), note.strip()[:200]
    p = s.get(m.Project, pay.project_id)
    log(s, p, "payment_rejected", user.employee_id, f"Payment rejected: {pay.amount_tnd:.0f} TND. {pay.note}")
    notify(s, f"Payment rejected: {p.project_id}", pay.note or "See the finance page", to_role="pm", kind="risk", project_id=p.project_id)
