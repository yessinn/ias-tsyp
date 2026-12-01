"""Client conversation on the tracking page: the assistant answers what it can, the PM answers the rest.

Also carries the client's answer to the proposed installation date (accept, or ask for another date with a
message). Staff are notified live; the client page refreshes every few seconds.
"""
from sqlmodel import Session, select

from .. import models as m
from ..state_machine import TransitionError, log, transition
from . import faq
from .bus import notify
from .requests_flow import client_view, event


def thread(s: Session, r: m.InstallRequest) -> list[dict]:
    return [x.model_dump(exclude={"read_by_staff", "read_by_client"}) for x in
            s.exec(select(m.ProjectMessage).where(m.ProjectMessage.request_id == r.request_id).order_by(m.ProjectMessage.id)).all()]


def _staff_link(r: m.InstallRequest) -> str:
    return f"/pm/projects/{r.project_id}#messages" if r.project_id else f"/pm/requests?open={r.request_id}"


def client_says(s: Session, r: m.InstallRequest, text: str):
    text = text.strip()
    if not text:
        raise TransitionError("Write a message.", status=422)
    s.add(m.ProjectMessage(request_id=r.request_id, sender="client", text=text[:1000]))
    v = client_view(s, r)
    p = s.get(m.Project, r.project_id) if r.project_id else None
    reply, escalate = faq.answer(text, v["label"], v["progress"], f"{p.launch_date:%a %d %b}" if p and p.launch_date else None)
    if reply:
        s.add(m.ProjectMessage(request_id=r.request_id, sender="assistant", text=reply))
    if escalate or not reply:  # a person answers
        notify(s, f"Message from {r.name.split()[0]} ({r.project_id or r.request_id})", text[:140], to_role="pm", link=_staff_link(r),
               project_id=r.project_id)


def staff_says(s: Session, r: m.InstallRequest, user: m.Employee, text: str, launch_date=None):
    if launch_date:
        p = s.get(m.Project, r.project_id) if r.project_id else None
        if not p:
            raise TransitionError("A date can be proposed once the project exists.")
        transition(s, p, "propose_date", user, launch_date=launch_date)
    if text.strip():
        s.add(m.ProjectMessage(request_id=r.request_id, sender="pm", user_id=user.employee_id, text=text.strip()[:1000], read_by_staff=True))
    for x in s.exec(select(m.ProjectMessage).where(m.ProjectMessage.request_id == r.request_id, m.ProjectMessage.read_by_staff == False)).all():  # noqa: E712
        x.read_by_staff = True


def client_date(s: Session, r: m.InstallRequest, accept: bool, text: str = ""):
    p = s.get(m.Project, r.project_id) if r.project_id else None
    if not p or p.state != "DATE_PROPOSED" or p.client_date != "proposed":
        raise TransitionError("There is no installation date waiting for your answer.")
    if accept:
        p.client_date = "accepted"
        event(s, r, f"You accepted the installation date {p.launch_date:%a %d %b}.")
        log(s, p, "client_date", "client", f"Client accepted the launch date {p.launch_date:%a %d %b}")
        notify(s, f"{p.project_id}: client accepted the date", f"{r.name}, {p.launch_date:%a %d %b}", to_role="pm", project_id=p.project_id)
    else:
        if len(text.strip()) < 3:
            raise TransitionError("Tell us which date suits you.", status=422)
        p.client_date = "other"
        s.add(m.ProjectMessage(request_id=r.request_id, sender="client", text=text.strip()[:1000]))
        log(s, p, "client_date", "client", f"Client asks for another date: {text.strip()[:120]}")
        notify(s, f"{p.project_id}: client asks for another date", text.strip()[:140], to_role="pm", kind="risk",
               project_id=p.project_id, link=f"/pm/projects/{p.project_id}#messages")
