"""Admin (project manager in the demo): engine constants, virtual hardware panel, event log, tower."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from .. import models as m
from ..auth import require
from ..config import settings
from ..db import get_session
from ..services import gps, hardware

router = APIRouter(prefix="/api/admin", tags=["admin"])
PM = Depends(require("admin"))  # settings, hardware, rules: administrator
READ = Depends(require("admin", "pm"))  # the PM reads weights and rules (ranking page)


@router.get("/settings", dependencies=[READ])
def get_settings(s: Session = Depends(get_session)):
    return [r.model_dump() for r in s.exec(select(m.Setting).order_by(m.Setting.group, m.Setting.key)).all()]


class SettingIn(BaseModel):
    value: float = Field(ge=0, le=100000)


@router.put("/settings/{key}")
def put_setting(key: str, body: SettingIn, user: m.Employee = PM, s: Session = Depends(get_session)):
    row = s.get(m.Setting, key)
    if not row:
        raise HTTPException(404, "Unknown setting.")
    old, row.value = row.value, str(body.value)
    s.add(m.Event(type="setting_changed", user_id=user.employee_id, detail=f"{key}: {old} -> {row.value}"))
    s.commit()
    return row.model_dump()


def update_tower(s: Session):
    """Tower: red if a blocked card or open incident, orange if a card is at risk, green otherwise."""
    open_inc = s.exec(select(m.Incident).where(m.Incident.status == "open")).first()
    blocked = s.exec(select(m.Notification).where(m.Notification.kind == "blocked", m.Notification.read == False)).first()  # noqa: E712
    risk = s.exec(select(m.Notification).where(m.Notification.kind == "risk", m.Notification.read == False)).first()  # noqa: E712
    if open_inc or blocked:
        hardware.tower_set("red", f"Open incident {open_inc.incident_id}" if open_inc else "Blocked card")
    elif risk:
        hardware.tower_set("orange", "Card at risk")
    else:
        hardware.tower_set("green", "All clear")


@router.get("/hardware", dependencies=[PM])
def hardware_panel(s: Session = Depends(get_session)):
    update_tower(s)
    return {"mode": settings.hardware_mode, "shelves": hardware.shelf_state, "tower": hardware.tower_state,
            "log": list(reversed(hardware.log)), "gps_speedup": gps.speedup["factor"]}


class SpeedIn(BaseModel):
    factor: float = Field(ge=1, le=600)


@router.put("/gps-speed", dependencies=[PM])
def gps_speed(body: SpeedIn):
    gps.speedup["factor"] = body.factor
    return gps.speedup


@router.get("/rules", dependencies=[READ])
def rules(s: Session = Depends(get_session)):
    return [r.model_dump() for r in s.exec(select(m.Rule)).all()]
