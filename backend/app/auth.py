"""Demo authentication: pick a seeded user, get a short-lived JWT. No passwords (demo only).

Roles are enforced on the server with `require(...)`. Object-level checks (e.g. a crew member only
sees their own dispatch) are done inside the routers.
"""
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, Request
from sqlmodel import Session

from .config import settings
from .db import get_session
from .models import Employee

ROLES = {"pm", "wh1", "wh2", "purchasing", "commercial", "hr", "crew", "tech_eng", "tech_mgr", "admin", "finance"}
ALGO = "HS256"


def create_token(emp: Employee) -> str:
    now = datetime.now(timezone.utc)
    payload = {"sub": emp.employee_id, "role": emp.app_role, "iat": now,
               "exp": now + timedelta(minutes=settings.jwt_expire_minutes)}
    return jwt.encode(payload, settings.jwt_secret, algorithm=ALGO)


def _token_from(request: Request) -> str | None:
    h = request.headers.get("authorization", "")
    if h.lower().startswith("bearer "):
        return h[7:]
    return request.query_params.get("token")  # SSE (EventSource cannot set headers)


def current_user(request: Request, s: Session = Depends(get_session)) -> Employee:
    tok = _token_from(request)
    if not tok:
        raise HTTPException(401, "Sign in to continue.")
    try:
        data = jwt.decode(tok, settings.jwt_secret, algorithms=[ALGO])
    except jwt.ExpiredSignatureError:
        raise HTTPException(401, "Your session expired. Sign in again.")
    except jwt.PyJWTError:
        raise HTTPException(401, "Invalid session. Sign in again.")
    emp = s.get(Employee, data.get("sub"))
    if not emp or emp.status != "active":
        raise HTTPException(401, "User not found or inactive.")
    if emp.sessions_valid_after and datetime.fromtimestamp(data.get("iat", 0), timezone.utc).replace(tzinfo=None) < emp.sessions_valid_after:
        raise HTTPException(401, "Your password was changed. Sign in again.")
    return emp


def require(*roles: str):
    """Dependency factory: only these app roles may call the endpoint."""
    allowed = set(roles)

    def dep(user: Employee = Depends(current_user)) -> Employee:
        if user.app_role not in allowed:
            raise HTTPException(403, f"Not available for your role ({user.app_role}).")
        return user

    return dep
