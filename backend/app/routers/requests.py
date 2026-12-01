"""Client portal (public, by tracking code) and request handling (manager, technical engineer, technical manager)."""
import time
from collections import defaultdict, deque
from datetime import date, datetime

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from .. import models as m
from ..auth import require
from ..config import settings
from ..db import get_session
from ..services import chatbot
from ..services import requests_flow as flow

router = APIRouter(prefix="/api", tags=["requests"])
_hits: dict[str, deque] = defaultdict(deque)


def public_limit(request: Request):
    """Public endpoints: 30 calls per minute per IP."""
    ip = request.client.host if request.client else "?"
    q, now = _hits[ip], time.monotonic()
    while q and now - q[0] > 60:
        q.popleft()
    if len(q) >= 30:
        raise HTTPException(429, "Too many requests. Wait a minute and try again.")
    q.append(now)


def by_code(s: Session, code: str) -> m.InstallRequest:
    r = s.exec(select(m.InstallRequest).where(m.InstallRequest.tracking_code == code.upper())).first()
    if not r:
        raise HTTPException(404, "No request with this tracking code.")
    return r


def by_id(s: Session, rid: str) -> m.InstallRequest:
    r = s.get(m.InstallRequest, rid)
    if not r:
        raise HTTPException(404, "Request not found.")
    return r


# ---------------------------------------------------------------- public (client portal)
class RequestIn(BaseModel):
    name: str = Field(min_length=3, max_length=80)
    phone: str = Field(pattern=r"^\+?[0-9 ]{8,16}$")
    address: str = Field("", max_length=160)
    lat: float = Field(ge=30.0, le=37.6)
    lon: float = Field(ge=7.5, le=11.7)


@router.post("/public/requests", status_code=201, dependencies=[Depends(public_limit)])
def submit(body: RequestIn, s: Session = Depends(get_session)):
    r = flow.create(s, body.name, body.phone, body.address, body.lat, body.lon)
    s.commit()
    return {"tracking_code": r.tracking_code}


@router.get("/public/requests/{code}", dependencies=[Depends(public_limit)])
def track(code: str, s: Session = Depends(get_session)):
    return flow.client_view(s, by_code(s, code))


@router.post("/public/requests/{code}/chat", dependencies=[Depends(public_limit)])
async def chat(code: str, text: str = Form("", max_length=1000), file: UploadFile | None = File(None), s: Session = Depends(get_session)):
    r = by_code(s, code)
    data = await file.read(settings.max_photo_bytes + 1) if file else None
    chatbot.handle(s, r, text, data)
    s.commit()
    return flow.client_view(s, r)


class AcceptQuoteIn(BaseModel):
    financing: str = Field(pattern="^(cash|bank|prosol)$")
    signed_name: str = Field(min_length=3, max_length=80)


@router.post("/public/requests/{code}/quote/accept", dependencies=[Depends(public_limit)])
def accept_quote(code: str, body: AcceptQuoteIn, s: Session = Depends(get_session)):
    r = by_code(s, code)
    flow.accept_quote(s, r, body.financing, body.signed_name)
    s.commit()
    return flow.client_view(s, r)


class DeclineIn(BaseModel):
    reason: str = Field("", max_length=300)


@router.post("/public/requests/{code}/quote/decline", dependencies=[Depends(public_limit)])
def decline_quote(code: str, body: DeclineIn, s: Session = Depends(get_session)):
    r = by_code(s, code)
    flow.decline_quote(s, r, body.reason)
    s.commit()
    return flow.client_view(s, r)


@router.get("/public/requests/{code}/files/{fid}")
def client_file(code: str, fid: int, s: Session = Depends(get_session)):
    """A photo the client sent in the chat, shown back in the conversation. Only with the request's tracking code."""
    r = by_code(s, code)
    f = s.get(m.RequestFile, fid)
    if not f or f.request_id != r.request_id:
        raise HTTPException(404, "File not found.")
    path = (settings.photo_dir / f.file_name).resolve()
    if settings.photo_dir.resolve() not in path.parents or not path.exists():
        raise HTTPException(404, "File missing.")
    return FileResponse(path, headers={"Cache-Control": "private, max-age=3600"})


class MessageIn(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


@router.post("/public/requests/{code}/messages", dependencies=[Depends(public_limit)])
def client_message(code: str, body: MessageIn, s: Session = Depends(get_session)):
    from ..services import conversation
    r = by_code(s, code)
    conversation.client_says(s, r, body.text)
    s.commit()
    return flow.client_view(s, r)


class DateAnswerIn(BaseModel):
    accept: bool
    text: str = Field("", max_length=1000)


@router.post("/public/requests/{code}/date", dependencies=[Depends(public_limit)])
def client_date(code: str, body: DateAnswerIn, s: Session = Depends(get_session)):
    from ..services import conversation
    r = by_code(s, code)
    conversation.client_date(s, r, body.accept, body.text)
    s.commit()
    return flow.client_view(s, r)


# ---------------------------------------------------------------- staff
STAFF = Depends(require("pm", "tech_mgr"))


@router.get("/requests", dependencies=[STAFF])
def list_requests(s: Session = Depends(get_session)):
    return [flow.staff_view(s, r) for r in s.exec(select(m.InstallRequest).order_by(m.InstallRequest.created_at.desc())).all()]


@router.post("/requests", status_code=201)
def register(body: RequestIn, user: m.Employee = Depends(require("pm")), s: Session = Depends(get_session)):
    """A client who phones or walks in: the manager registers the request; it then follows the same flow."""
    r = flow.create(s, body.name, body.phone, body.address, body.lat, body.lon)
    s.add(m.RequestEvent(request_id=r.request_id, text=f"Registered by phone or at the office by {user.name}.", public=False,
                         user_id=user.employee_id))
    s.commit()
    return {"tracking_code": r.tracking_code, "request_id": r.request_id}


@router.get("/requests/engineers", dependencies=[Depends(require("pm"))])
def engineers(s: Session = Depends(get_session)):
    return [{"employee_id": e.employee_id, "name": e.name} for e in s.exec(select(m.Employee).where(m.Employee.app_role == "tech_eng"))]


@router.get("/requests/{rid}")
def get_request(rid: str, user: m.Employee = Depends(require("pm", "tech_mgr", "tech_eng")), s: Session = Depends(get_session)):
    r = by_id(s, rid)
    if user.app_role == "tech_eng" and r.engineer_id != user.employee_id:
        raise HTTPException(404, "Request not found.")
    return flow.staff_view(s, r)


@router.get("/requests/{rid}/messages", dependencies=[STAFF])
def staff_thread(rid: str, s: Session = Depends(get_session)):
    from ..services import conversation
    r = by_id(s, rid)
    p = s.get(m.Project, r.project_id) if r.project_id else None
    return {"request_id": r.request_id, "client_name": r.name, "messages": conversation.thread(s, r),
            "proposed_date": p.launch_date if p else None, "client_date": p.client_date if p else "", "state": p.state if p else r.status}


class StaffMessageIn(BaseModel):
    text: str = Field("", max_length=1000)
    launch_date: date | None = None


@router.post("/requests/{rid}/messages")
def staff_message(rid: str, body: StaffMessageIn, user: m.Employee = Depends(require("pm")), s: Session = Depends(get_session)):
    from ..services import conversation
    r = by_id(s, rid)
    if not body.text.strip() and not body.launch_date:
        raise HTTPException(422, "Write a message or propose a date.")
    conversation.staff_says(s, r, user, body.text, body.launch_date)
    s.commit()
    return staff_thread(rid, s)


class AcceptIn(BaseModel):
    engineer_id: str | None = Field(None, pattern=r"^E\d{2}$")
    visit_at: datetime | None = None


@router.post("/requests/{rid}/accept")
def accept(rid: str, body: AcceptIn, user: m.Employee = Depends(require("pm")), s: Session = Depends(get_session)):
    r = by_id(s, rid)
    flow.accept(s, r, user, body.engineer_id, body.visit_at)
    s.commit()
    return flow.staff_view(s, r)


class NoteIn(BaseModel):
    note: str = Field(min_length=3, max_length=300)


@router.post("/requests/{rid}/reject")
def reject(rid: str, body: NoteIn, user: m.Employee = Depends(require("pm")), s: Session = Depends(get_session)):
    r = by_id(s, rid)
    flow.reject(s, r, user, body.note)
    s.commit()
    return flow.staff_view(s, r)


@router.post("/requests/{rid}/approve")
def approve(rid: str, user: m.Employee = Depends(require("tech_mgr")), s: Session = Depends(get_session)):
    r = by_id(s, rid)
    q = flow.approve(s, r, user)
    s.commit()
    return {"status": r.status, "total_tnd": q["total_tnd"]}


@router.post("/requests/{rid}/send-back")
def send_back(rid: str, body: NoteIn, user: m.Employee = Depends(require("tech_mgr")), s: Session = Depends(get_session)):
    r = by_id(s, rid)
    flow.send_back(s, r, user, body.note)
    s.commit()
    return flow.staff_view(s, r)


# ---------------------------------------------------------------- technical engineer (site visits)
ENG = Depends(require("tech_eng"))


@router.get("/visits")
def my_visits(user: m.Employee = ENG, s: Session = Depends(get_session)):
    q = select(m.InstallRequest).where(m.InstallRequest.engineer_id == user.employee_id).order_by(m.InstallRequest.visit_at)
    return [flow.staff_view(s, r) for r in s.exec(q).all()]


class SurveyIn(BaseModel):
    info: dict


@router.post("/visits/{rid}/submit")
def submit_survey(rid: str, body: SurveyIn, user: m.Employee = ENG, s: Session = Depends(get_session)):
    r = by_id(s, rid)
    if r.engineer_id != user.employee_id or r.status != "SURVEY_SCHEDULED":
        raise HTTPException(409, "This visit is not open for you.")
    body.info.setdefault("preferences", {})["system"] = "grid"
    flow.complete_info(s, r, body.info, user.employee_id)
    if r.visit_at:
        from .. import constants
        from ..services import hr
        hr.record(s, user.employee_id, "site_visit", r.request_id, r.visit_at, m.utcnow(), margin_min=constants.get_all(s)["hr_visit_margin_min"])
    s.commit()
    return flow.staff_view(s, r)


@router.post("/visits/{rid}/photo")
async def survey_photo(rid: str, kind: str = Form(..., pattern="^(panel|roof|bill|ownership|cin|steg)$"), file: UploadFile = File(...),
                       user: m.Employee = ENG, s: Session = Depends(get_session)):
    r = by_id(s, rid)
    if r.engineer_id != user.employee_id:
        raise HTTPException(404, "Request not found.")
    data = await file.read(settings.max_photo_bytes + 1)
    f, _, _ = chatbot._store_file(s, r, kind, data)
    f.check_note = f"Taken on site by {user.name}"
    s.commit()
    return f.model_dump()


@router.get("/request-files/{fid}")
def request_file(fid: int, user: m.Employee = Depends(require("pm", "tech_mgr", "tech_eng")), s: Session = Depends(get_session)):
    f = s.get(m.RequestFile, fid)
    if not f:
        raise HTTPException(404, "File not found.")
    r = s.get(m.InstallRequest, f.request_id)
    if user.app_role == "tech_eng" and r.engineer_id != user.employee_id:
        raise HTTPException(404, "File not found.")
    if user.app_role == "pm" and f.kind == "cin":
        raise HTTPException(403, "ID documents are reserved for the technical manager.")
    path = (settings.photo_dir / f.file_name).resolve()
    if settings.photo_dir.resolve() not in path.parents or not path.exists():
        raise HTTPException(404, "File missing.")
    return FileResponse(path)
