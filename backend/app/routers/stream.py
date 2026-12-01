"""Server-Sent Events stream + notification list."""
import asyncio

from fastapi import HTTPException, APIRouter, Depends, Request
from sqlmodel import Session, or_, select
from sse_starlette.sse import EventSourceResponse

from .. import models as m
from ..auth import current_user
from ..db import get_session
from ..services import bus

router = APIRouter(prefix="/api", tags=["notifications"])


@router.get("/stream")
async def stream(request: Request, user: m.Employee = Depends(current_user)):
    sub = bus.subscribe(user.employee_id, user.app_role)

    async def gen():
        try:
            yield {"event": "hello", "data": '{"kind":"hello"}'}
            while not await request.is_disconnected():
                try:
                    msg = await asyncio.wait_for(sub.queue.get(), timeout=15)
                    yield {"event": "message", "data": msg}
                except asyncio.TimeoutError:
                    yield {"event": "ping", "data": "{}"}
        finally:
            bus.unsubscribe(sub)

    return EventSourceResponse(gen())


def mine(user: m.Employee):
    return or_(m.Notification.to_user == user.employee_id, m.Notification.to_role == user.app_role)


@router.get("/notifications")
def notifications(user: m.Employee = Depends(current_user), s: Session = Depends(get_session)):
    rows = s.exec(select(m.Notification).where(mine(user)).order_by(m.Notification.ts.desc()).limit(50)).all()
    return [n.model_dump() for n in rows]


@router.post("/notifications/{nid}/read")
def read_one(nid: int, user: m.Employee = Depends(current_user), s: Session = Depends(get_session)):
    n = s.get(m.Notification, nid)
    if not n or not (n.to_user == user.employee_id or n.to_role == user.app_role):
        raise HTTPException(404, "Notification not found.")
    if not n.read:
        n.read, n.read_at = True, m.utcnow()
        s.commit()
    return n.model_dump()


@router.post("/notifications/read")
def read_all(user: m.Employee = Depends(current_user), s: Session = Depends(get_session)):
    for n in s.exec(select(m.Notification).where(mine(user), m.Notification.read == False)).all():  # noqa: E712
        n.read, n.read_at = True, m.utcnow()
    s.commit()
    return {"ok": True}
