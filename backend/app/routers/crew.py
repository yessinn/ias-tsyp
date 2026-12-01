"""Crew mobile API + the virtual gate. Object-level check: a crew member only acts on their own trip.

Consent: GPS position is stored only after the crew member accepted it on the consent screen.
Photos: JPEG/PNG/WebP only, max 5 MB, verified with Pillow, stored under a random file name.
"""
import io
import time
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from PIL import Image
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from .. import constants
from .. import models as m
from ..auth import current_user, require
from ..config import settings
from ..db import get_session
from ..services import hardware
from ..services.bus import notify
from ..services.admin_file import latest_test, test_view
from ..state_machine import TransitionError, current_carts, items_by_sku, log, project_lines, transition

router = APIRouter(prefix="/api", tags=["crew"])
CREW = Depends(require("crew"))
ALLOWED = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}


def my_dispatch(s: Session, dispatch_id: int, user: m.Employee) -> m.Dispatch:
    d = s.get(m.Dispatch, dispatch_id)
    if not d or not s.exec(select(m.DispatchCrew).where(m.DispatchCrew.dispatch_id == dispatch_id,
                                                        m.DispatchCrew.employee_id == user.employee_id)).first():
        raise HTTPException(404, "Mission not found in your assignments.")
    return d


def mission_view(s: Session, d: m.Dispatch) -> dict:
    p = s.get(m.Project, d.project_id)
    c = s.get(m.Client, p.client_id)
    v = s.get(m.Vehicle, d.vehicle_id)
    items = items_by_sku(s)
    crew = s.exec(select(m.DispatchCrew).where(m.DispatchCrew.dispatch_id == d.id)).all()
    since = d.departed_at or d.planned_departure  # photos of this trip (actual departure, else planned)
    kinds = {ph.kind: ph.id for ph in s.exec(select(m.Photo).where(m.Photo.project_id == p.project_id,
                                                                    m.Photo.ts >= since))} if since else {}
    return {"dispatch_id": d.id, "trip_id": d.trip_id, "date": d.date, "status": d.status,
            "project_id": p.project_id, "state": p.state, "progress_pct": p.progress_pct,
            "client_name": c.client_name, "town": p.town, "lat": p.lat, "lon": p.lon, "box_color": p.box_color,
            "ticket_id": p.ticket_id, "vehicle": f"{v.brand} {v.model}", "plate": v.plate_fake, "vehicle_id": v.vehicle_id,
            "crew": [{"employee_id": x.employee_id, "name": s.get(m.Employee, x.employee_id).name,
                      "is_driver": x.is_driver} for x in crew],
            "materials": [{"sku": k, "qty": q, "name": items[k].name} for k, q in project_lines(s, p.project_id).items()],
            "planned_departure": d.planned_departure, "departed_at": d.departed_at, "arrived_at": d.arrived_at,
            "install_started_at": d.install_started_at, "install_finished_at": d.install_finished_at,
            "returned_at": d.returned_at, "photos": kinds, "install_hours": p.install_hours,
            "carts_ready": all(x.status == "approved" for x in current_carts(s, p)),
            "tests": test_view(latest_test(s, p.project_id)),
            "before_photo_max_min": constants.get_all(s)["before_photo_max_min"],
            "delivery": delivery_view(s, s.exec(select(m.DeliveryNote).where(m.DeliveryNote.dispatch_id == d.id)).first())}


def delivery_view(s: Session, bl: m.DeliveryNote | None) -> dict | None:
    if not bl:
        return None
    import json
    items = items_by_sku(s)
    return {**bl.model_dump(exclude={"lines"}), "lines": [{"sku": k, "qty": q, "name": items[k].name, "warehouse": items[k].warehouse}
                                                          for k, q in json.loads(bl.lines).items()]}


@router.get("/crew/missions")
def missions(user: m.Employee = CREW, s: Session = Depends(get_session)):
    q = select(m.Dispatch).join(m.DispatchCrew, m.DispatchCrew.dispatch_id == m.Dispatch.id).where(
        m.DispatchCrew.employee_id == user.employee_id, m.Dispatch.status == "approved").order_by(m.Dispatch.date)
    return [mission_view(s, d) for d in s.exec(q).all()]


class ConsentIn(BaseModel):
    gps: bool


@router.post("/crew/consent")
def consent(body: ConsentIn, user: m.Employee = CREW, s: Session = Depends(get_session)):
    user.gps_consent_at = m.utcnow() if body.gps else None
    s.add(m.Event(type="consent", user_id=user.employee_id, detail="GPS consent " + ("given" if body.gps else "withdrawn")))
    s.commit()
    return {"gps_consent": body.gps}


@router.post("/crew/missions/{dispatch_id}/depart")
def depart(dispatch_id: int, user: m.Employee = CREW, s: Session = Depends(get_session)):
    d = my_dispatch(s, dispatch_id, user)
    p = s.get(m.Project, d.project_id)
    if p.state != "LOADED":
        raise TransitionError("Pass the departure check at the gate first (truck loaded).")
    d.departed_at = m.utcnow()
    log(s, p, "departed", user.employee_id, f"Departure {d.departed_at:%H:%M}")
    from ..services import hr
    for dc in s.exec(select(m.DispatchCrew).where(m.DispatchCrew.dispatch_id == d.id)).all():
        hr.record(s, dc.employee_id, "departure", p.project_id, d.planned_departure, d.departed_at, evaluate_now=False)
    hr.evaluate(s)
    s.commit()
    return mission_view(s, d)


class ArriveIn(BaseModel):
    lat: float | None = Field(None, ge=-90, le=90)
    lon: float | None = Field(None, ge=-180, le=180)


@router.post("/crew/missions/{dispatch_id}/arrive")
def arrive(dispatch_id: int, body: ArriveIn, user: m.Employee = CREW, s: Session = Depends(get_session)):
    d = my_dispatch(s, dispatch_id, user)
    p = s.get(m.Project, d.project_id)
    gps = body.model_dump() if user.gps_consent_at else {"lat": None, "lon": None}  # no consent -> no position
    transition(s, p, "arrive", user, **gps)
    s.commit()
    return mission_view(s, d)


@router.post("/crew/missions/{dispatch_id}/photo")
async def photo(dispatch_id: int, kind: str = Form(..., pattern="^(before|after)$"), file: UploadFile = File(...),
                user: m.Employee = CREW, s: Session = Depends(get_session)):
    d = my_dispatch(s, dispatch_id, user)
    p = s.get(m.Project, d.project_id)
    if p.state != "ON_SITE":
        raise TransitionError("Photos are taken on site.")
    if kind == "after" and not d.install_started_at:
        raise TransitionError("Start the install timer before the after photo.")
    data = await file.read(settings.max_photo_bytes + 1)
    if len(data) > settings.max_photo_bytes:
        raise HTTPException(413, "Photo is larger than 5 MB. Take it again at a lower resolution.")
    try:
        img = Image.open(io.BytesIO(data))
        img.verify()
        ext = ALLOWED[img.format]
    except Exception:
        raise HTTPException(415, "Only JPEG, PNG or WebP photos are accepted.")
    settings.photo_dir.mkdir(parents=True, exist_ok=True)
    name = f"{uuid.uuid4().hex}{ext}"  # random name: no path traversal, no client data in file names
    (settings.photo_dir / name).write_bytes(data)
    ph = m.Photo(project_id=p.project_id, kind=kind, file_name=name, taken_by=user.employee_id,
                 lat=d.arrived_lat if user.gps_consent_at else None, lon=d.arrived_lon if user.gps_consent_at else None)
    s.add(ph)
    log(s, p, f"photo_{kind}", user.employee_id, f"{kind.capitalize()} photo")
    if kind == "before" and d.arrived_at:
        limit = constants.get_all(s)["before_photo_max_min"]
        late = (m.utcnow() - d.arrived_at).total_seconds() / 60
        from ..services import hr
        hr.record(s, user.employee_id, "before_photo", p.project_id, d.arrived_at, m.utcnow(), margin_min=limit)
        if late > limit:  # accepted (work must go on) but traced and reported at once
            log(s, p, "late_photo", user.employee_id, f"Before photo {late:.0f} min after arrival (limit {limit:.0f} min)")
            notify(s, f"{p.project_id}: late before photo", f"{late:.0f} min after arrival (limit {limit:.0f} min), {user.name}",
                   to_role="pm", kind="risk", project_id=p.project_id)
    s.commit()
    return mission_view(s, d)


@router.post("/crew/missions/{dispatch_id}/timer/{what}")
def timer(dispatch_id: int, what: str, user: m.Employee = CREW, s: Session = Depends(get_session)):
    d = my_dispatch(s, dispatch_id, user)
    p = s.get(m.Project, d.project_id)
    if p.state != "ON_SITE":
        raise TransitionError("The install timer runs on site.")
    if what == "start":
        if not s.exec(select(m.Photo).where(m.Photo.project_id == p.project_id, m.Photo.kind == "before")).first():
            raise TransitionError("Take the before photo first.")
        bl = s.exec(select(m.DeliveryNote).where(m.DeliveryNote.dispatch_id == d.id)).first()
        if bl and not bl.confirmed_at:
            raise TransitionError("Confirm the delivery of the materials first (delivery note).")
        d.install_started_at = m.utcnow()
    elif what == "stop":
        if not d.install_started_at:
            raise TransitionError("Start the timer first.")
        d.install_finished_at = m.utcnow()
    else:
        raise HTTPException(404)
    log(s, p, f"timer_{what}", user.employee_id, f"Install timer {what} {m.utcnow():%H:%M}")
    s.commit()
    return mission_view(s, d)


class DeliveryIn(BaseModel):
    received_by: str = Field(min_length=3, max_length=80)


@router.post("/crew/missions/{dispatch_id}/delivery")
def confirm_delivery(dispatch_id: int, body: DeliveryIn, user: m.Employee = CREW, s: Session = Depends(get_session)):
    """Materials unloaded on site and checked against the delivery note; the receiver's name is recorded."""
    d = my_dispatch(s, dispatch_id, user)
    p = s.get(m.Project, d.project_id)
    if p.state != "ON_SITE":
        raise TransitionError("Confirm the delivery on site, after arrival.")
    bl = s.exec(select(m.DeliveryNote).where(m.DeliveryNote.dispatch_id == d.id)).first()
    if not bl:
        raise TransitionError("No delivery note for this trip.", status=404)
    if not bl.confirmed_at:
        bl.confirmed_at, bl.confirmed_by, bl.received_by = m.utcnow(), user.employee_id, body.received_by.strip()
        log(s, p, "delivered", user.employee_id, f"Delivery note {bl.number} confirmed, received by {bl.received_by}")
        notify(s, f"{p.project_id}: materials delivered", f"{bl.number}, received by {bl.received_by}", to_role="pm", project_id=p.project_id)
        s.commit()
    return mission_view(s, d)


class TestsIn(BaseModel):
    dc_voltage_v: float = Field(ge=0, le=2000)
    insulation_mohm: float = Field(ge=0, le=10000)
    earth_ohm: float = Field(ge=0, le=10000)
    checks: dict[str, bool] = {}


@router.post("/crew/missions/{dispatch_id}/tests")
def tests(dispatch_id: int, body: TestsIn, user: m.Employee = CREW, s: Session = Depends(get_session)):
    """Electrical tests on site after installing (commissioning). Leaving needs a passed report."""
    from ..services.admin_file import record_tests
    d = my_dispatch(s, dispatch_id, user)
    p = s.get(m.Project, d.project_id)
    if p.state != "ON_SITE" or not d.install_finished_at:
        raise TransitionError("Run the tests on site, after stopping the install timer.")
    record_tests(s, p, user, d.id, body.dc_voltage_v, body.insulation_mohm, body.earth_ohm, body.checks)
    s.commit()
    return mission_view(s, d)


@router.post("/crew/missions/{dispatch_id}/finish")
def finish(dispatch_id: int, user: m.Employee = CREW, s: Session = Depends(get_session)):
    d = my_dispatch(s, dispatch_id, user)
    transition(s, s.get(m.Project, d.project_id), "finish_install", user)
    s.commit()
    return mission_view(s, d)


# ---------------------------------------------------------------- virtual gate (one gate at the W1 door)
GATE_TTL = 15 * 60
_gate: dict[str, float] = {}  # ref -> scan time


class GateIn(BaseModel):
    uid: str = Field(max_length=40)


@router.post("/gate/scan")
def gate_scan(body: GateIn, user: m.Employee = Depends(require("crew", "pm")), s: Session = Depends(get_session)):
    """Gate sends only a UID (appendix A). Look it up, then try the departure check for any scanned kit."""
    now = time.time()
    for k in [k for k, t in _gate.items() if now - t > GATE_TTL]:
        del _gate[k]
    tag = s.get(m.RfidTag, body.uid)
    if not tag:
        hardware.gate_feedback("reject", "Unknown tag")
        return {"result": "reject", "msg": "Unknown tag. Use a registered crew card, truck tag or kit tag."}
    _gate[tag.ref] = now
    kits = [r for r in _gate if r.startswith("A") and (p := s.get(m.Project, r)) and p.state == "DISPATCH_APPROVED"]
    if not kits:
        msg = f"{tag.kind.capitalize()} {tag.ref} scanned. Scan the kit tag."
        return {"result": "pending", "msg": msg, "scanned": sorted(_gate)}
    p = s.get(m.Project, kits[0])
    d = s.exec(select(m.Dispatch).where(m.Dispatch.project_id == p.project_id, m.Dispatch.status == "approved")).first()
    driver = s.exec(select(m.DispatchCrew).where(m.DispatchCrew.dispatch_id == d.id, m.DispatchCrew.is_driver == True)).first()  # noqa: E712
    actor = s.get(m.Employee, driver.employee_id)
    try:
        transition(s, p, "load", actor, scanned_refs=list(_gate))
    except TransitionError as e:
        hardware.gate_feedback("reject", e.message[:60])
        s.rollback()
        return {"result": "reject", "msg": e.message, "missing": e.reasons, "scanned": sorted(_gate)}
    s.commit()
    hardware.gate_feedback("ok", f"{p.project_id} loaded")
    for r in [r for r in list(_gate)]:
        del _gate[r]
    return {"result": "ok", "msg": f"Departure check passed. {p.project_id} is loaded.", "project_id": p.project_id}


@router.get("/gate/tags")
def gate_tags(user: m.Employee = Depends(require("crew", "pm")), s: Session = Depends(get_session)):
    """Tags for the virtual gate buttons."""
    return [t.model_dump() for t in s.exec(select(m.RfidTag)).all()]


# ---------------------------------------------------------------- photo files
@router.get("/delivery-notes/{number}")
def delivery_note(number: str, user: m.Employee = Depends(require("pm", "crew", "wh1", "wh2")), s: Session = Depends(get_session)):
    """Printable delivery note. Warehouses see it without the client's name (project ID only)."""
    bl = s.get(m.DeliveryNote, number)
    if not bl:
        raise HTTPException(404, "Delivery note not found.")
    d = s.get(m.Dispatch, bl.dispatch_id)
    if user.app_role == "crew" and not s.exec(select(m.DispatchCrew).where(m.DispatchCrew.dispatch_id == d.id, m.DispatchCrew.employee_id == user.employee_id)).first():
        raise HTTPException(404, "Delivery note not found.")
    p, v = s.get(m.Project, bl.project_id), s.get(m.Vehicle, d.vehicle_id)
    crew = s.exec(select(m.DispatchCrew).where(m.DispatchCrew.dispatch_id == d.id)).all()
    show_client = user.app_role in ("pm", "crew")
    c = s.get(m.Client, p.client_id)
    return {**delivery_view(s, bl), "trip_id": d.trip_id, "date": d.date, "vehicle": f"{v.brand} {v.model}", "plate": v.plate_fake,
            "crew": [{"name": s.get(m.Employee, x.employee_id).name, "is_driver": x.is_driver} for x in crew],
            "client_name": c.client_name if show_client else None, "town": p.town, "kwp": p.kwp}


@router.get("/photos/{photo_id}")
def get_photo(photo_id: int, user: m.Employee = Depends(current_user), s: Session = Depends(get_session)):
    ph = s.get(m.Photo, photo_id)
    if not ph:
        raise HTTPException(404, "Photo not found.")
    if user.app_role != "pm":
        crew_ok = s.exec(select(m.DispatchCrew).join(m.Dispatch, m.Dispatch.id == m.DispatchCrew.dispatch_id).where(
            m.Dispatch.project_id == ph.project_id, m.DispatchCrew.employee_id == user.employee_id)).first()
        if not crew_ok:
            raise HTTPException(403, "Not available for your role.")
    path = (settings.photo_dir / ph.file_name).resolve()
    if settings.photo_dir.resolve() not in path.parents or not path.exists():
        raise HTTPException(404, "Photo file missing.")
    return FileResponse(path)
