"""Dispatch planning (M3): propose a day, approve / reject, override a deferral, re-dispatch."""
from datetime import date

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from .. import models as m
from ..auth import require
from ..db import get_session
from ..services import dispatch as svc

router = APIRouter(prefix="/api/dispatch", tags=["dispatch"])
PM = Depends(require("pm"))


class ProposeIn(BaseModel):
    day: date
    project_ids: list[str] | None = None
    force: list[str] = []


@router.post("/propose")
def propose(body: ProposeIn, user: m.Employee = PM, s: Session = Depends(get_session)):
    return svc.propose(s, body.day, user, body.project_ids, set(body.force))


@router.get("/day/{day}", dependencies=[PM])
def day_view(day: date, s: Session = Depends(get_session)):
    names = {e.employee_id: e.name for e in s.exec(select(m.Employee)).all()}
    out = []
    for d in s.exec(select(m.Dispatch).where(m.Dispatch.date == day,
                                             m.Dispatch.status.in_(("proposed", "approved", "done")))
                    .order_by(m.Dispatch.trip_id, m.Dispatch.trip_order)).all():
        v = s.get(m.Vehicle, d.vehicle_id)
        p = s.get(m.Project, d.project_id)
        crew = s.exec(select(m.DispatchCrew).where(m.DispatchCrew.dispatch_id == d.id)).all()
        out.append({**d.model_dump(), "plate": v.plate_fake, "vehicle": f"{v.brand} {v.model}", "state": p.state,
                    "town": p.town, "kwp": p.kwp,
                    "crew": [{"employee_id": c.employee_id, "name": names[c.employee_id], "is_driver": c.is_driver}
                             for c in crew]})
    deferred = s.exec(select(m.Event).where(m.Event.type == "dispatch_deferred")
                      .order_by(m.Event.ts.desc()).limit(30)).all()
    return {"day": day, "trips": out, "recent_deferrals": [e.model_dump() for e in deferred]}


@router.post("/{project_id}/approve")
def approve(project_id: str, user: m.Employee = PM, s: Session = Depends(get_session)):
    return svc.approve(s, project_id, user)


class RejectIn(BaseModel):
    reason: str = Field("", max_length=300)


@router.post("/{project_id}/reject")
def reject(project_id: str, body: RejectIn, user: m.Employee = PM, s: Session = Depends(get_session)):
    return svc.reject(s, project_id, body.reason, user)


class BreakdownIn(BaseModel):
    vehicle_id: str = Field(pattern=r"^V\d{2}$")
    day: date
    reason: str = Field("breakdown", max_length=120)


@router.post("/breakdown")
def breakdown(body: BreakdownIn, user: m.Employee = PM, s: Session = Depends(get_session)):
    return svc.redispatch(s, body.vehicle_id, body.day, body.reason, user)


@router.get("/resources", dependencies=[PM])
def resources(s: Session = Depends(get_session)):
    return {"vehicles": [v.model_dump() for v in s.exec(select(m.Vehicle)).all()],
            "vehicle_unavailability": [u.model_dump() for u in s.exec(select(m.VehicleUnavailability)).all()],
            "crew": [{"employee_id": e.employee_id, "name": e.name, "is_driver": e.is_driver, "licence": e.licence,
                      "electrician_certified": e.electrician_certified}
                     for e in s.exec(select(m.Employee).where(m.Employee.app_role == "crew")).all()],
            "employee_unavailability": [u.model_dump() for u in s.exec(select(m.EmployeeUnavailability)).all()]}
