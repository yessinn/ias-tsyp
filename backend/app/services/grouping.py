"""Runs M10 on the live data: classifies far projects, proposes groups (once), applies the PM's decision.

Triggered by project creation, payment validation, STEG approval and stock receipts. Groups wait for the
PM's approval; approval reserves the stock of every member (no double allocation) and lets M3 put the
members on one trip even beyond the usual detour limit.
"""
import json

from sqlmodel import Session, select

from .. import constants
from .. import models as m
from ..engines.m10_grouping import Cand, classify, propose
from ..engines.m3_dispatch import W1, road_km
from ..state_machine import TransitionError, log, project_lines
from .bus import notify

OPEN = ("NEW", "DATE_PROPOSED", "ACCEPTED")  # before the warehouses
HOLD = OPEN + ("STOCK_REQUESTED", "PARTIAL_PICKED")  # reservations count until picking is done


def available(s: Session, exclude: str | None = None) -> dict[str, int]:
    stock = {i.sku: i.stock_qty for i in s.exec(select(m.Item)).all()}
    for r in s.exec(select(m.StockReservation)).all():
        p = s.get(m.Project, r.project_id)
        if r.project_id != exclude and p and p.state in HOLD:
            stock[r.sku] = stock.get(r.sku, 0) - r.qty
    return stock


def membership(s: Session) -> dict[str, tuple[str, str]]:
    out = {}
    for g in s.exec(select(m.RegionalGroup).where(m.RegionalGroup.status.in_(["proposed", "approved"]))).all():  # type: ignore[attr-defined]
        for mm in s.exec(select(m.RegionalGroupMember).where(m.RegionalGroupMember.group_id == g.group_id)).all():
            out[mm.project_id] = (g.group_id, g.status)
    return out


def candidates(s: Session) -> list[Cand]:
    mem, stock = membership(s), available(s)
    out = []
    for p in s.exec(select(m.Project).where(m.Project.state.in_(OPEN))).all():  # type: ignore[attr-defined]
        lines = project_lines(s, p.project_id)
        own = {r.sku: r.qty for r in s.exec(select(m.StockReservation).where(m.StockReservation.project_id == p.project_id)).all()}
        stock_ok = all(stock.get(k, 0) + own.get(k, 0) >= q for k, q in lines.items())
        g = mem.get(p.project_id)
        out.append(Cand(p.project_id, p.town, p.lat, p.lon, p.payment_pct, road_km(W1, (p.lat, p.lon)),
                        p.steg_status == "approved", stock_ok, g[0] if g else None, g[1] if g else None))
    return out


def status_of(s: Session, p: m.Project) -> dict:
    c = constants.get_all(s)
    cands = candidates(s)
    me = next((x for x in cands if x.project_id == p.project_id), None)
    if me is None:  # already in the warehouses or later
        return {"key": "in_flow", "label": "In progress", "reason": "", "responsible": "", "action": "", "nearby": [],
                "road_km": round(road_km(W1, (p.lat, p.lon)))}
    st = classify(me, cands, c)
    return {**st.__dict__, "road_km": round(me.road_km), "group_id": me.group}


def planning_block(s: Session, p: m.Project) -> str | None:
    """Reason why a project may not go to the warehouses yet (regional rules), or None."""
    st = status_of(s, p)
    if st["key"] in ("blocked_payment", "waiting_group", "group_proposed"):
        return st["reason"]
    return None


def evaluate(s: Session) -> list[str]:
    """Propose new groups and announce newly independent projects. Idempotent."""
    c = constants.get_all(s)
    cands = candidates(s)
    rejected = {tuple(sorted(json.loads(g.note or "[]"))) for g in s.exec(select(m.RegionalGroup).where(m.RegionalGroup.status == "rejected")).all()
                if g.note.startswith("[")}
    made = []
    for prop in propose(cands, c):
        ids = tuple(sorted(pid for pid, _ in prop["members"]))
        if ids in rejected:
            continue
        n = len(s.exec(select(m.RegionalGroup)).all()) + 1
        g = m.RegionalGroup(group_id=f"G{n:03d}", radius_km=c["group_radius_km"], reasons=json.dumps(prop["reasons"]), note=json.dumps(list(ids)))
        s.add(g)
        s.flush()
        for pid, d in prop["members"]:
            s.add(m.RegionalGroupMember(group_id=g.group_id, project_id=pid, distance_km=d))
            log(s, s.get(m.Project, pid), "group_proposed", "system", f"Regional group {g.group_id} proposed: " + ", ".join(ids))
        towns = ", ".join(f"{pid} {s.get(m.Project, pid).town} ({s.get(m.Project, pid).payment_pct}%)" for pid in ids)
        notify(s, f"{len(ids)} projects are ready for regional installation planning", f"{towns}. Within {c['group_radius_km']:.0f} km. Approve the group?",
               to_role="pm", kind="risk", link=f"/pm/regions?open={g.group_id}")
        made.append(g.group_id)
    for x in cands:
        p = s.get(m.Project, x.project_id)
        st = classify(x, cands, c)
        if st.key == "independent" and not p.ready_notified:
            p.ready_notified = True
            notify(s, f"New installation project ready for planning: {p.town}",
                   f"{p.project_id}: payment completed, STEG approved, materials and team available.", to_role="pm", project_id=p.project_id)
    return made


def decide(s: Session, gid: str, user: m.Employee, approve: bool, note: str = "") -> m.RegionalGroup:
    g = s.get(m.RegionalGroup, gid)
    if not g:
        raise TransitionError("Group not found.", status=404)
    if g.status != "proposed":
        raise TransitionError("This group is already decided.")
    members = [mm.project_id for mm in s.exec(select(m.RegionalGroupMember).where(m.RegionalGroupMember.group_id == gid)).all()]
    g.decided_at, g.decided_by = m.utcnow(), user.employee_id
    if not approve:
        g.status = "rejected"
        for pid in members:
            log(s, s.get(m.Project, pid), "group_rejected", user.employee_id, f"Regional group {gid} rejected: {note}")
        return g
    stock, need = available(s), {}
    for pid in members:
        for k, q in project_lines(s, pid).items():
            need[k] = need.get(k, 0) + q
    short = [f"{k}: {stock.get(k, 0)} free for {q}" for k, q in need.items() if stock.get(k, 0) < q]
    if short:
        raise TransitionError("Not enough free stock for the whole group: " + "; ".join(short) + ".", short)
    g.status = "approved"
    for pid in members:
        for k, q in project_lines(s, pid).items():
            s.add(m.StockReservation(project_id=pid, sku=k, qty=q, group_id=gid))
        p = s.get(m.Project, pid)
        log(s, p, "group_approved", user.employee_id, f"Regional group {gid} approved: " + ", ".join(members) + ". Materials reserved.")
        r = s.exec(select(m.InstallRequest).where(m.InstallRequest.project_id == pid)).first()
        if r:
            from .requests_flow import event
            event(s, r, "Good news: your installation is planned together with another one nearby. We now set the date.", user.employee_id)
    for role in ("wh1", "wh2"):
        notify(s, f"Regional group {gid}: materials reserved", ", ".join(members), to_role=role)
    notify(s, f"Regional group {gid} approved", ", ".join(members) + ": propose a common launch date, then plan one shared trip.",
           to_role="pm", project_id=members[0])
    return g
