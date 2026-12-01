"""User management (administrator = project manager): list, create, change role, deactivate, reset password.

Temporary passwords are shown once to the administrator and must be changed at the next sign-in.
"""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from .. import models as m
from ..accounts import ROLE_TAG, new_password, unique_email
from ..auth import require
from ..db import get_session
from ..passwords import hash_password

router = APIRouter(prefix="/api/admin/users", tags=["users"])
ADMIN = require("admin")
TEAM = {"pm": "Management", "wh1": "Stock", "wh2": "Stock", "purchasing": "Purchasing", "crew": "Field",
        "tech_eng": "Technical", "tech_mgr": "Technical", "commercial": "Sales", "hr": "HR",
        "admin": "Management", "finance": "Finance"}
ROLES = "^(" + "|".join(ROLE_TAG) + ")$"


def view(e: m.Employee) -> dict:
    return {"employee_id": e.employee_id, "name": e.name, "role": e.role, "app_role": e.app_role, "email": e.email,
            "team": e.team, "status": e.status, "is_driver": e.is_driver, "electrician_certified": e.electrician_certified,
            "must_change_password": e.must_change_password}


def _now():
    return datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)


@router.get("")
def list_users(_: m.Employee = Depends(ADMIN), s: Session = Depends(get_session)):
    return [view(e) for e in s.exec(select(m.Employee).order_by(m.Employee.employee_id)).all()]


class UserIn(BaseModel):
    name: str = Field(min_length=3, max_length=80, pattern=r"^[^\s].*\s.*[^\s]$")  # first and last name
    role: str = Field(min_length=2, max_length=60)  # job title shown in the app
    app_role: str = Field(pattern=ROLES)
    is_driver: bool = False
    electrician_certified: bool = False


@router.post("", status_code=201)
def create_user(body: UserIn, admin: m.Employee = Depends(ADMIN), s: Session = Depends(get_session)):
    ids = [int(e.employee_id[1:]) for e in s.exec(select(m.Employee)).all() if e.employee_id[1:].isdigit()]
    eid = f"E{max(ids, default=0) + 1:02d}"
    pw = new_password()
    e = m.Employee(employee_id=eid, name=body.name.strip(), role=body.role.strip(), app_role=body.app_role,
                   team=TEAM.get(body.app_role, "Staff"), is_driver=body.is_driver, electrician_certified=body.electrician_certified,
                   licence="B" if body.is_driver else "", hire_date=_now().date(), status="active", is_simulated=False,
                   password_hash=hash_password(pw), must_change_password=True)
    e.email = unique_email(s, e.name, e.app_role)
    s.add(e)
    s.add(m.Event(type="user_created", user_id=admin.employee_id, detail=f"{eid} {e.email} ({e.app_role})"))
    s.commit()
    return {"user": view(e), "temp_password": pw}


class UserPatch(BaseModel):
    app_role: str | None = Field(None, pattern=ROLES)
    role: str | None = Field(None, min_length=2, max_length=60)
    status: str | None = Field(None, pattern="^(active|inactive)$")


@router.patch("/{eid}")
def update_user(eid: str, body: UserPatch, admin: m.Employee = Depends(ADMIN), s: Session = Depends(get_session)):
    e = s.get(m.Employee, eid)
    if not e:
        raise HTTPException(404, "User not found.")
    if e.employee_id == admin.employee_id and (body.status == "inactive" or (body.app_role and body.app_role != e.app_role)):
        raise HTTPException(409, "You cannot deactivate yourself or change your own role.")
    changes = []
    if body.app_role and body.app_role != e.app_role:
        e.app_role, e.team = body.app_role, TEAM.get(body.app_role, e.team)
        e.email = unique_email(s, e.name, e.app_role, e.employee_id)  # the email shows the role
        e.sessions_valid_after = _now()
        changes.append(f"role {e.app_role}, email {e.email}")
    if body.role:
        e.role = body.role.strip()
        changes.append(f"title {e.role}")
    if body.status and body.status != e.status:
        e.status = body.status
        changes.append(body.status)
    if changes:
        s.add(m.Event(type="user_updated", user_id=admin.employee_id, detail=f"{eid}: " + ", ".join(changes)))
    s.commit()
    return view(e)


@router.post("/{eid}/reset-password")
def reset_password(eid: str, admin: m.Employee = Depends(ADMIN), s: Session = Depends(get_session)):
    e = s.get(m.Employee, eid)
    if not e:
        raise HTTPException(404, "User not found.")
    pw = new_password()
    e.password_hash, e.must_change_password, e.sessions_valid_after = hash_password(pw), True, _now()
    s.add(m.Event(type="password_reset", user_id=admin.employee_id, detail=f"{eid} {e.email}"))
    s.commit()
    return {"email": e.email, "temp_password": pw}
