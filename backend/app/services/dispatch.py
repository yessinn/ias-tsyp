"""Glue between the database and the M3 engine: gather the day's inputs, store proposals, re-dispatch."""
from datetime import date, datetime, timedelta

from sqlmodel import Session, select

from .. import constants
from .. import models as m
from ..engines.m3_dispatch import Job, Person, Veh, plan_day
from ..state_machine import TransitionError, log, transition
from .bus import notify

PLANNABLE = ("ACCEPTED", "STOCK_REQUESTED", "PARTIAL_PICKED", "MERGED")


def _off(rows, key, day):
    return {getattr(r, key) for r in rows if r.date_from <= day <= r.date_to}


def booked_on(s: Session, day: date, exclude_projects=()) -> tuple[set[str], set[str]]:
    """Vehicles and people already in an approved trip that day."""
    veh, ppl = set(), set()
    for dsp in s.exec(select(m.Dispatch).where(m.Dispatch.date == day, m.Dispatch.status == "approved")).all():
        if dsp.project_id in exclude_projects:
            continue
        veh.add(dsp.vehicle_id)
        for c in s.exec(select(m.DispatchCrew).where(m.DispatchCrew.dispatch_id == dsp.id)).all():
            ppl.add(c.employee_id)
    return veh, ppl


def last_returns(s: Session, before: datetime) -> dict[str, datetime]:
    """End of each driver's latest trip before `before` (for the 24 h rest rule)."""
    out: dict[str, datetime] = {}
    q = select(m.Dispatch, m.DispatchCrew).where(m.DispatchCrew.dispatch_id == m.Dispatch.id,
                                                 m.DispatchCrew.is_driver == True,  # noqa: E712
                                                 m.Dispatch.status.in_(("approved", "done")))
    for dsp, c in s.exec(q).all():
        end = dsp.returned_at or dsp.planned_return
        if end and end < before and (c.employee_id not in out or end > out[c.employee_id]):
            out[c.employee_id] = end
    return out


def inputs(s: Session, day: date, project_ids: list[str] | None = None):
    q = select(m.Project).where(m.Project.state.in_(PLANNABLE), m.Project.steg_status == "approved")
    q = q.where(m.Project.project_id.in_(project_ids)) if project_ids else q.where(m.Project.launch_date == day)
    projects = [p for p in s.exec(q).all()
                if not s.exec(select(m.Dispatch).where(m.Dispatch.project_id == p.project_id,
                                                       m.Dispatch.status == "approved")).first()]
    from .grouping import membership
    grp = {pid: g for pid, (g, st) in membership(s).items() if st == "approved"}
    jobs = [Job(p.project_id, p.lat, p.lon, p.est_load_weight_kg, p.install_hours, p.kwp, p.requested_date,
                island=p.town == "Kerkennah", group=grp.get(p.project_id)) for p in projects]
    b_veh, b_ppl = booked_on(s, day)
    v_off = _off(s.exec(select(m.VehicleUnavailability)).all(), "vehicle_id", day)
    vehicles = [Veh(v.vehicle_id, v.model, v.type, v.max_persons, v.max_payload_kg, v.fuel_l_per_100km)
                for v in s.exec(select(m.Vehicle)).all()
                if v.vehicle_id not in v_off and v.vehicle_id not in b_veh and v.status == "available"]
    e_off = _off(s.exec(select(m.EmployeeUnavailability)).all(), "employee_id", day)
    dep = datetime(day.year, day.month, day.day, 8)
    lr = last_returns(s, dep)
    people = [Person(e.employee_id, e.name, e.is_driver, e.licence, e.electrician_certified, lr.get(e.employee_id))
              for e in s.exec(select(m.Employee).where(m.Employee.app_role == "crew", m.Employee.status == "active")).all()
              if e.employee_id not in e_off and e.employee_id not in b_ppl]
    return jobs, vehicles, people


def propose(s: Session, day: date, user: m.Employee, project_ids: list[str] | None = None,
            force: set[str] = frozenset()) -> dict:
    jobs, vehicles, people = inputs(s, day, project_ids)
    if not jobs:
        return {"day": day, "assignments": [], "deferred": {}, "status": "NO_PROJECTS"}
    c = constants.get_all(s)
    plan = plan_day(day, jobs, vehicles, people, c, set(force))
    ids = [j.project_id for j in jobs]
    for old in s.exec(select(m.Dispatch).where(m.Dispatch.project_id.in_(ids), m.Dispatch.status == "proposed")).all():
        old.status = "replaced"
    n = len(s.exec(select(m.Dispatch)).all())
    for k, a in enumerate(plan.assignments, start=1):
        trip_id = f"T{day:%m%d}-{n + k:03d}"
        for order, pid in enumerate(a.project_ids, start=1):
            dsp = m.Dispatch(project_id=pid, trip_id=trip_id, trip_order=order, date=day, vehicle_id=a.vehicle_id,
                             status="proposed", reason=" ".join(a.reasons), cost_tnd=a.cost, km=a.km,
                             planned_departure=a.departure, planned_return=a.returns,
                             planned_arrival=a.departure + timedelta(hours=0.5))
            s.add(dsp)
            s.flush()
            for e in a.crew:
                s.add(m.DispatchCrew(dispatch_id=dsp.id, employee_id=e, is_driver=e == a.driver))
            log(s, s.get(m.Project, pid), "dispatch_proposed", user.employee_id,
                f"Trip {trip_id}: {a.vehicle_id}, crew {', '.join(a.crew)}, {a.cost:.0f} TND")
    for pid, why in plan.deferred.items():
        log(s, s.get(m.Project, pid), "dispatch_deferred", user.employee_id, " ".join(why))
    s.commit()
    return {"day": day, "status": plan.status,
            "assignments": [a.__dict__ for a in plan.assignments], "deferred": plan.deferred}


def redispatch(s: Session, vehicle_id: str, day: date, reason: str, user: m.Employee) -> dict:
    """A vehicle breaks down: block it for the day, cancel its trips that have not left, plan again."""
    s.add(m.VehicleUnavailability(vehicle_id=vehicle_id, date_from=day, date_to=day, reason=reason))
    affected = []
    for dsp in s.exec(select(m.Dispatch).where(m.Dispatch.vehicle_id == vehicle_id, m.Dispatch.date == day,
                                               m.Dispatch.status.in_(("proposed", "approved")))).all():
        if dsp.departed_at:
            continue
        p = s.get(m.Project, dsp.project_id)
        was_approved = dsp.status == "approved"
        dsp.status = "cancelled"
        dsp.reason = f"Vehicle {vehicle_id} unavailable: {reason}"
        if was_approved and p.state == "DISPATCH_APPROVED":
            transition(s, p, "redispatch", user, reason=reason)
        affected.append(p.project_id)
    s.flush()
    notify(s, f"Vehicle {vehicle_id} unavailable on {day:%a %d %b}", f"{reason}. {len(affected)} project(s) re-planned.",
           to_role="pm", kind="risk", link=f"/pm/dispatch?day={day.isoformat()}")
    s.commit()
    plan = propose(s, day, user, affected) if affected else {"assignments": [], "deferred": {}}
    return {"affected": affected, **plan}


def approve(s: Session, project_id: str, user: m.Employee) -> dict:
    p = s.get(m.Project, project_id)
    if not p:
        raise TransitionError("Project not found.", status=404)
    transition(s, p, "approve_dispatch", user)
    s.commit()
    return {"project_id": p.project_id, "state": p.state, "progress_pct": p.progress_pct}


def reject(s: Session, project_id: str, reason: str, user: m.Employee) -> dict:
    dsp = s.exec(select(m.Dispatch).where(m.Dispatch.project_id == project_id, m.Dispatch.status == "proposed")).first()
    if not dsp:
        raise TransitionError("No proposal to reject.", status=404)
    dsp.status = "rejected"
    log(s, s.get(m.Project, project_id), "dispatch_rejected", user.employee_id, reason or "Rejected by manager")
    s.commit()
    return {"ok": True}
