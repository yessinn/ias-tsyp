"""In-process pub/sub for Server-Sent Events + notifications stored in the database.

Each SSE client subscribes with its user id and role; a message is delivered if it targets that
user, that role, or everyone ("*"). Single-process demo: no external broker needed.
"""
import asyncio
import json
from dataclasses import dataclass

from sqlalchemy import event
from sqlmodel import Session

from ..models import Notification


@dataclass
class Sub:
    user_id: str
    role: str
    queue: asyncio.Queue


_subs: list[Sub] = []
_loop: asyncio.AbstractEventLoop | None = None


def set_loop(loop):
    global _loop
    _loop = loop


def subscribe(user_id: str, role: str) -> Sub:
    sub = Sub(user_id, role, asyncio.Queue(maxsize=200))
    _subs.append(sub)
    return sub


def unsubscribe(sub: Sub):
    if sub in _subs:
        _subs.remove(sub)


def publish(kind: str, data: dict, to_role: str | None = None, to_user: str | None = None):
    """Thread-safe: endpoints run in a threadpool, queues live on the event loop."""
    msg = json.dumps({"kind": kind, **data}, default=str)
    for sub in list(_subs):
        if (to_user and sub.user_id != to_user) or (to_role and to_role != "*" and sub.role != to_role):
            continue
        if _loop and _loop.is_running():
            _loop.call_soon_threadsafe(_put, sub.queue, msg)
        else:
            _put(sub.queue, msg)


def _put(q: asyncio.Queue, msg: str):
    if not q.full():
        q.put_nowait(msg)


ROLE_HOME = {"wh1": "/warehouse", "wh2": "/warehouse", "purchasing": "/purchasing", "tech_mgr": "/reviews", "tech_eng": "/visits", "hr": "/hr", "finance": "/finance"}


def notify(s: Session, title: str, body: str = "", *, to_role: str | None = None, to_user: str | None = None,
           kind: str = "info", project_id: str | None = None, link: str = "") -> Notification:
    """Stored now, pushed to the open screens only once the transaction is committed (never for a rollback)."""
    if not link:
        link = f"/pm/projects/{project_id}" if project_id and to_role == "pm" else ROLE_HOME.get(to_role or "", "")
    n = Notification(title=title, body=body, to_role=to_role, to_user=to_user, kind=kind, project_id=project_id, link=link)
    s.add(n)
    s.flush()
    s.info.setdefault("gpc_pending", []).append(
        ({"id": n.id, "title": title, "body": body, "level": kind, "project_id": project_id, "link": link, "ts": n.ts}, to_role, to_user))
    return n


@event.listens_for(Session, "after_commit")
def _push(session):
    for data, role, user in session.info.pop("gpc_pending", []):
        publish("notification", data, to_role=role, to_user=user)


@event.listens_for(Session, "after_rollback")
def _drop(session):
    session.info.pop("gpc_pending", None)
