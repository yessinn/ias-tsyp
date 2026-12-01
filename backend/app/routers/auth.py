"""Sign-in with work email and password. Rate limited (simple in-memory window)."""
import time
from datetime import datetime, timezone
from collections import defaultdict, deque

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from ..auth import create_token, current_user
from ..db import get_session
from ..models import Employee, Event
from ..passwords import hash_password, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])
_hits: dict[str, deque] = defaultdict(deque)
LIMIT, WINDOW = 10, 60  # 10 failed sign-ins per minute per client IP (password guessing)


def _ip(request: Request) -> str:
    return request.client.host if request.client else "?"


def rate_limit(request: Request):
    q, now = _hits[_ip(request)], time.monotonic()
    while q and now - q[0] > WINDOW:
        q.popleft()
    if len(q) >= LIMIT:
        raise HTTPException(429, "Too many failed sign-ins. Wait a minute and try again.")


class LoginIn(BaseModel):
    email: str = Field(min_length=5, max_length=120, pattern=r"^[^@\s]+@[^@\s]+$")
    password: str = Field(min_length=1, max_length=128)


def public(e: Employee) -> dict:
    return {"employee_id": e.employee_id, "name": e.name, "role": e.role, "app_role": e.app_role, "email": e.email,
            "must_change_password": e.must_change_password,
            "is_driver": e.is_driver, "electrician_certified": e.electrician_certified,
            "gps_consent": e.gps_consent_at is not None}


@router.post("/login", dependencies=[Depends(rate_limit)])
def login(body: LoginIn, request: Request, s: Session = Depends(get_session)):
    e = s.exec(select(Employee).where(Employee.email == body.email.strip().lower())).first()
    # Same message whether the email or the password is wrong (no account probing).
    if not e or e.status != "active" or not verify_password(body.password, e.password_hash):
        _hits[_ip(request)].append(time.monotonic())
        raise HTTPException(401, "Wrong email or password.")
    return {"token": create_token(e), "user": public(e)}


@router.get("/me")
def me(user: Employee = Depends(current_user)):
    return public(user)


class PasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=10, max_length=128)


def check_strength(pw: str):
    if not any(c.isalpha() for c in pw) or not any(c.isdigit() for c in pw):
        raise HTTPException(422, "Use at least 10 characters with letters and digits.")


@router.post("/password")
def change_password(body: PasswordIn, request: Request, user: Employee = Depends(current_user), s: Session = Depends(get_session)):
    """Change my password. Other sessions of this account are signed out; this one gets a new token."""
    rate_limit(request)
    if not verify_password(body.current_password, user.password_hash):
        _hits[_ip(request)].append(time.monotonic())
        raise HTTPException(401, "Current password is wrong.")
    if body.new_password == body.current_password:
        raise HTTPException(422, "Choose a password different from the current one.")
    check_strength(body.new_password)
    user.password_hash = hash_password(body.new_password)
    user.must_change_password = False
    user.sessions_valid_after = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)
    s.add(Event(type="password_changed", user_id=user.employee_id, detail="Password changed by the user"))
    s.commit()
    return {"token": create_token(user), "user": public(user)}
