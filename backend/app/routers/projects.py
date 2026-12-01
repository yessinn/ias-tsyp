"""Project manager API: board, create, actions (state machine), ranking (M2), map, archive, incidents."""
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from .. import constants
from .. import models as m
from ..auth import current_user, require
from ..db import get_session
from ..engines.m1_compat import check_kit
from ..engines.m2_rank import rank
from ..state_machine import (ACTIVE, TransitionError, allowed_actions, compat, items_by_sku, project_lines,
                             template_lines, transition)

router = APIRouter(prefix="/api", tags=["projects"])
PM = Depends(require("pm"))


def card(p: m.Project, client: m.Client | None) -> dict:
    return {"project_id": p.project_id, "client_name": client.client_name if client else None, "town": p.town,
            "lat": p.lat, "lon": p.lon, "state": p.state, "progress_pct": p.progress_pct, "kwp": p.kwp,
            "template_id": p.template_id, "launch_date": p.launch_date, "requested_date": p.requested_date,
            "payment_pct": p.payment_pct, "steg_status": p.steg_status, "box_color": p.box_color,
            "ticket_id": p.ticket_id, "state_since": p.state_since, "km": p.est_road_km_from_W1,
            "warranty_end": p.warranty_end, "contract_value_tnd": p.contract_value_tnd}


def get_project(s: Session, pid: str) -> m.Project:
    p = s.get(m.Project, pid)
    if not p:
        raise HTTPException(404, f"Project {pid} not found.")
    return p


@router.get("/projects", dependencies=[PM])
def list_projects(scope: str = Query("active", pattern="^(active|all|after_sales|archived)$"),
                  s: Session = Depends(get_session)):
    q = select(m.Project, m.Client).where(m.Project.client_id == m.Client.client_id)
    if scope == "active":
        q = q.where(m.Project.state.in_(ACTIVE))
    elif scope == "after_sales":
        q = q.where(m.Project.state.in_(("DONE", "AFTER_SALES")))
    elif scope == "archived":
        q = q.where(m.Project.state == "ARCHIVED")
    return [card(p, c) for p, c in s.exec(q.order_by(m.Project.project_id.desc())).all()]


@router.get("/templates", dependencies=[PM])
def templates(s: Session = Depends(get_session)):
    items = items_by_sku(s)
    out: dict[str, list] = {}
    for b in s.exec(select(m.BomTemplateLine)).all():
        it = items[b.sku]
        out.setdefault(b.template_id, []).append({"sku": b.sku, "qty": b.qty, "name": it.name,
                                                  "warehouse": it.warehouse, "category": it.category})
    return {"templates": out, "items": [{"sku": i.sku, "name": i.name, "category": i.category,
                                         "warehouse": i.warehouse, "rated_w": i.rated_w} for i in items.values()]}


class KitIn(BaseModel):
    template_id: str = Field(pattern=r"^T[\d.]+$")
    lines: dict[str, int]


@router.post("/projects/check-kit", dependencies=[PM])
def check(body: KitIn, s: Session = Depends(get_session)):
    items = items_by_sku(s)
    unknown = [k for k in body.lines if k not in items]
    if unknown:
        raise HTTPException(422, "Unknown SKU: " + ", ".join(unknown))
    return check_kit(body.lines, items, template_lines(s, body.template_id), constants.get_all(s)).as_dict()


class ProjectIn(BaseModel):
    client_name: str = Field(min_length=3, max_length=80)
    town: str = Field(min_length=2, max_length=40)
    lat: float = Field(ge=33.0, le=37.6)
    lon: float = Field(ge=7.5, le=11.7)
    payment_pct: int = Field(ge=0, le=100)
    template_id: str = Field(pattern=r"^T[\d.]+$")
    lines: dict[str, int] | None = None
    requested_date: date
    launch_date: date | None = None
    steg_status: str = Field("pending", pattern="^(pending|approved)$")
    contract_value_tnd: float = Field(0, ge=0)


@router.post("/projects", status_code=201)
def create_project(body: ProjectIn, user: m.Employee = PM, s: Session = Depends(get_session)):
    from ..engines.m3_dispatch import W1, road_km
    tpl = template_lines(s, body.template_id)
    if not tpl:
        raise HTTPException(422, f"Template {body.template_id} not found.")
    lines = body.lines or tpl
    items = items_by_sku(s)
    if any(k not in items for k in lines):
        raise HTTPException(422, "Unknown SKU in materials.")
    nc = len(s.exec(select(m.Client)).all()) + 1
    client = m.Client(client_id=f"C{nc:04d}", client_name=body.client_name.strip(), town=body.town, lat=body.lat,
                      lon=body.lon, payment_pct=body.payment_pct, is_simulated=False)
    last = s.exec(select(m.Project.project_id).order_by(m.Project.project_id.desc())).first()
    pid = f"A{int(last[1:]) + 1:05d}" if last else "A00001"
    kwp = round(sum((items[k].rated_w or 0) * q for k, q in lines.items() if items[k].category == "panel") / 1000, 1)
    s.add(client)
    s.flush()
    p = m.Project(project_id=pid, client_id=client.client_id, town=body.town, lat=body.lat, lon=body.lon,
                  template_id=body.template_id, kwp=kwp, requested_date=body.requested_date,
                  payment_pct=body.payment_pct, steg_status=body.steg_status,
                  est_road_km_from_W1=round(road_km(W1, (body.lat, body.lon)), 1),
                  est_load_weight_kg=round(sum(items[k].weight_kg * q for k, q in lines.items()), 1),
                  contract_value_tnd=body.contract_value_tnd, is_simulated=False)
    s.add(p)
    s.flush()
    for k, q in lines.items():
        if q > 0:
            s.add(m.ProjectLine(project_id=pid, sku=k, qty=q))
    s.add(m.Event(project_id=pid, type="created", user_id=user.employee_id, to_state="NEW",
                  detail=f"Project created from template {body.template_id}"))
    if body.payment_pct and body.contract_value_tnd:  # payment received before the project was entered
        s.add(m.Payment(project_id=pid, amount_tnd=round(body.contract_value_tnd * body.payment_pct / 100, 1), kind="deposit", method="transfer",
                        recorded_by=user.employee_id, status="validated", validated_by="import", validated_at=m.utcnow(),
                        note="recorded at creation"))
    if p.steg_status == "approved":  # STEG file already done outside the app
        for step in ("file_ready", "submitted", "steg_approved"):
            s.add(m.AdminStep(project_id=pid, step=step, user_id=user.employee_id, note="recorded at creation"))
    s.flush()
    from ..services import grouping
    grouping.evaluate(s)
    r = compat(s, p)
    if body.launch_date:
        transition(s, p, "propose_date", user, launch_date=body.launch_date)
    s.commit()
    return {**card(p, client), "compat": r.as_dict()}


@router.get("/projects/{pid}", dependencies=[PM])
def detail(pid: str, s: Session = Depends(get_session)):
    p = get_project(s, pid)
    client = s.get(m.Client, p.client_id)
    items = items_by_sku(s)
    lines = [{"sku": k, "qty": q, "name": items[k].name, "warehouse": items[k].warehouse}
             for k, q in project_lines(s, pid).items()]
    events = s.exec(select(m.Event).where(m.Event.project_id == pid).order_by(m.Event.ts)).all()
    names = {e.employee_id: e.name for e in s.exec(select(m.Employee)).all()}
    carts = []
    for c in s.exec(select(m.Cart).where(m.Cart.project_id == pid).order_by(m.Cart.id)).all():
        cl = s.exec(select(m.CartLine).where(m.CartLine.cart_id == c.id)).all()
        carts.append({"id": c.id, "warehouse": c.warehouse, "status": c.status, "ticket_id": c.ticket_id,
                      "picked": sum(x.qty_picked for x in cl), "needed": sum(x.qty_needed for x in cl),
                      "approved_at": c.approved_at})
    dispatches = []
    for d in s.exec(select(m.Dispatch).where(m.Dispatch.project_id == pid).order_by(m.Dispatch.id.desc())).all():
        crew = s.exec(select(m.DispatchCrew).where(m.DispatchCrew.dispatch_id == d.id)).all()
        v = s.get(m.Vehicle, d.vehicle_id)
        dispatches.append({**d.model_dump(), "plate": v.plate_fake, "vehicle": f"{v.brand} {v.model}",
                           "crew": [{"employee_id": c.employee_id, "name": names[c.employee_id],
                                     "is_driver": c.is_driver} for c in crew]})
    photos = [{"id": ph.id, "kind": ph.kind, "ts": ph.ts, "is_simulated": ph.is_simulated}
              for ph in s.exec(select(m.Photo).where(m.Photo.project_id == pid)).all()]
    incidents = [i.model_dump() for i in s.exec(select(m.Incident).where(m.Incident.project_id == pid,
                                                                          m.Incident.is_scenario == False)).all()]  # noqa: E712
    return {**card(p, client), "lines": lines, "carts": carts, "dispatches": dispatches, "photos": photos,
            "incidents": incidents, "compat": compat(s, p).as_dict(), "actions": allowed_actions(p, "pm"),
            "events": [{**e.model_dump(), "user_name": names.get(e.user_id, e.user_id)} for e in events],
            "remaining_paid": p.remaining_paid, "install_hours": p.install_hours,
            "weight_kg": p.est_load_weight_kg, "client_date": p.client_date,
            "request_id": (lambda r: r.request_id if r else None)(s.exec(select(m.InstallRequest).where(m.InstallRequest.project_id == pid)).first()),
            "delivery_notes": [{"number": b.number, "dispatch_id": b.dispatch_id, "confirmed_at": b.confirmed_at, "received_by": b.received_by}
                               for b in s.exec(select(m.DeliveryNote).where(m.DeliveryNote.project_id == pid)).all()]}


class LinesIn(BaseModel):
    lines: dict[str, int]


@router.put("/projects/{pid}/lines")
def edit_lines(pid: str, body: LinesIn, user: m.Employee = PM, s: Session = Depends(get_session)):
    p = get_project(s, pid)
    if p.state not in ("NEW", "DATE_PROPOSED"):
        raise TransitionError("Materials can only change before the card is accepted.")
    items = items_by_sku(s)
    if any(k not in items or q < 0 for k, q in body.lines.items()):
        raise HTTPException(422, "Unknown SKU or negative quantity.")
    for ln in s.exec(select(m.ProjectLine).where(m.ProjectLine.project_id == pid)).all():
        s.delete(ln)
    s.flush()
    for k, q in body.lines.items():
        if q > 0:
            s.add(m.ProjectLine(project_id=pid, sku=k, qty=q))
    s.add(m.Event(project_id=pid, type="lines_changed", user_id=user.employee_id,
                  detail=", ".join(f"{k} x{q}" for k, q in body.lines.items() if q)))
    s.flush()
    r = compat(s, p)
    s.commit()
    return r.as_dict()


class ActionIn(BaseModel):
    launch_date: date | None = None
    remaining_payment_received: bool = False
    demo_override: bool = False


@router.post("/projects/{pid}/actions/{action}")
def act(pid: str, action: str, body: ActionIn, user: m.Employee = PM, s: Session = Depends(get_session)):
    p = get_project(s, pid)
    ev = transition(s, p, action, user, **body.model_dump())
    s.commit()
    return {"project_id": pid, "state": p.state, "progress_pct": p.progress_pct, "event": ev.detail}


@router.get("/projects/{pid}/admin-file", dependencies=[PM])
def admin_file(pid: str, s: Session = Depends(get_session)):
    from ..services import admin_file as af
    return af.view(s, get_project(s, pid))


class StepIn(BaseModel):
    note: str = Field("", max_length=200)


@router.post("/projects/{pid}/admin-file/{step}")
def admin_step(pid: str, step: str, body: StepIn, user: m.Employee = Depends(require("pm")), s: Session = Depends(get_session)):
    """STEG / ANME file: record the next step (in order)."""
    from ..services import admin_file as af
    p = get_project(s, pid)
    af.mark(s, p, step, user, body.note)
    s.commit()
    return af.view(s, p)


@router.get("/projects/{pid}/planning", dependencies=[PM])
def planning(pid: str, s: Session = Depends(get_session)):
    """Planning status: stage, blocking reason, who acts, what unblocks it (M10 for far projects)."""
    from ..services.grouping import status_of
    return status_of(s, get_project(s, pid))


@router.get("/regions", dependencies=[PM])
def regions(s: Session = Depends(get_session)):
    import json
    from ..engines.m10_grouping import classify
    from ..services import grouping
    c = constants.get_all(s)
    cands = grouping.candidates(s)
    rows = []
    for x in cands:
        if x.road_km <= c["regional_km_from_w1"]:
            continue
        p = s.get(m.Project, x.project_id)
        st = classify(x, cands, c)
        rows.append({"project_id": x.project_id, "client_name": s.get(m.Client, p.client_id).client_name, "town": x.town, "lat": x.lat, "lon": x.lon,
                     "paid_pct": x.paid_pct, "road_km": round(x.road_km), "group_id": x.group, **st.__dict__})
    groups = []
    for g in s.exec(select(m.RegionalGroup).order_by(m.RegionalGroup.created_at.desc())).all():
        mem = s.exec(select(m.RegionalGroupMember).where(m.RegionalGroupMember.group_id == g.group_id)).all()
        groups.append({**g.model_dump(exclude={"note"}), "reasons": json.loads(g.reasons),
                       "members": [{"project_id": x.project_id, "distance_km": x.distance_km, "town": s.get(m.Project, x.project_id).town,
                                    "paid_pct": s.get(m.Project, x.project_id).payment_pct,
                                    "client_name": s.get(m.Client, s.get(m.Project, x.project_id).client_id).client_name,
                                    "lat": s.get(m.Project, x.project_id).lat, "lon": s.get(m.Project, x.project_id).lon} for x in mem]})
    return {"radius_km": c["group_radius_km"], "regional_km": c["regional_km_from_w1"], "min_pct": c["group_min_pct"],
            "projects": sorted(rows, key=lambda r: r["project_id"]), "groups": groups}


@router.post("/regions/evaluate")
def regions_evaluate(user: m.Employee = Depends(require("pm")), s: Session = Depends(get_session)):
    from ..services import grouping
    made = grouping.evaluate(s)
    s.commit()
    return {"new_groups": made}


class DecideIn(BaseModel):
    approve: bool
    note: str = Field("", max_length=300)


@router.post("/regions/groups/{gid}/decide")
def regions_decide(gid: str, body: DecideIn, user: m.Employee = Depends(require("pm")), s: Session = Depends(get_session)):
    from ..services import grouping
    if not body.approve and len(body.note.strip()) < 3:
        raise HTTPException(422, "Give a reason to reject the group.")
    g = grouping.decide(s, gid, user, body.approve, body.note)
    s.commit()
    return {"group_id": g.group_id, "status": g.status}


@router.get("/ranking", dependencies=[PM])
def ranking(s: Session = Depends(get_session)):
    projects = s.exec(select(m.Project).where(m.Project.state.in_(("NEW", "DATE_PROPOSED", "ACCEPTED")))).all()
    lines = {p.project_id: project_lines(s, p.project_id) for p in projects}
    stock = {i.sku: i.stock_qty for i in s.exec(select(m.Item)).all()}
    crew = s.exec(select(m.Employee).where(m.Employee.app_role == "crew")).all()
    un = [(u.employee_id, u.date_from, u.date_to) for u in s.exec(select(m.EmployeeUnavailability)).all()]
    res = rank(projects, lines, stock, crew, un, constants.get_all(s), m.today())
    from ..services.grouping import planning_block
    for r in res:  # M10: far projects that are not fully paid wait for payment or a regional group
        why = None if r.excluded else planning_block(s, s.get(m.Project, r.project_id))
        if why:
            r.excluded, r.score = why, 0.0
    res.sort(key=lambda r: (r.excluded is not None, -r.score))
    clients = {p.project_id: s.get(m.Client, p.client_id) for p in projects}
    by = {p.project_id: p for p in projects}
    return [{**r.__dict__, **card(by[r.project_id], clients[r.project_id])} for r in res]


@router.get("/events", dependencies=[PM])
def events(limit: int = Query(40, le=200), s: Session = Depends(get_session)):
    names = {e.employee_id: e.name for e in s.exec(select(m.Employee)).all()}
    rows = s.exec(select(m.Event).order_by(m.Event.ts.desc(), m.Event.id.desc()).limit(limit)).all()
    return [{**e.model_dump(), "user_name": names.get(e.user_id, e.user_id)} for e in rows]


@router.get("/map", dependencies=[PM])
def map_data(s: Session = Depends(get_session)):
    from ..services import gps
    wh = [w.model_dump() for w in s.exec(select(m.Warehouse)).all()]
    q = select(m.Project, m.Client).where(m.Project.client_id == m.Client.client_id, m.Project.state.in_(ACTIVE))
    projects = [card(p, c) for p, c in s.exec(q).all()]
    return {"warehouses": wh, "projects": projects, "vehicles": gps.positions(s)}


@router.get("/archive", dependencies=[PM])
def archive(s: Session = Depends(get_session)):
    today = m.today()
    q = select(m.Project, m.Client).where(m.Project.client_id == m.Client.client_id,
                                          m.Project.state.in_(("DONE", "AFTER_SALES", "ARCHIVED")))
    out = []
    for p, c in s.exec(q.order_by(m.Project.project_id.desc())).all():
        left = (p.warranty_end - today).days if p.warranty_end else None
        status = "expired" if left is not None and left < 0 else ("ending" if left is not None and left < 90 else "active")
        out.append({**card(p, c), "warranty_days_left": left, "warranty_status": status})
    return out


class IncidentIn(BaseModel):
    project_id: str = Field(pattern=r"^A\d{5}$")
    type: str = Field(min_length=3, max_length=60)
    description: str = Field("", max_length=500)
    lines: dict[str, int] | None = None


@router.post("/incidents")
def raise_incident(body: IncidentIn, user: m.Employee = Depends(current_user), s: Session = Depends(get_session)):
    """Any role may raise an incident (warehouses only know the project ID, which is all this needs)."""
    p = get_project(s, body.project_id)
    if body.lines:
        items = items_by_sku(s)
        if any(k not in items or q < 0 for k, q in body.lines.items()):
            raise HTTPException(422, "Unknown SKU or negative quantity.")
    transition(s, p, "raise_incident", user, type=body.type, description=body.description, lines=body.lines)
    s.commit()
    return {"project_id": p.project_id, "state": p.state, "ticket_id": p.ticket_id, "progress_pct": p.progress_pct}
