"""The project card state machine. ONE module, ONE source of truth for every state change.

    NEW -> DATE_PROPOSED -> ACCEPTED -> STOCK_REQUESTED -> PARTIAL_PICKED (25%) -> MERGED (55%)
        -> DISPATCH_APPROVED (70%) -> LOADED (85%) -> ON_SITE -> INSTALLED (95%) -> DONE (100%)
        -> AFTER_SALES -> ARCHIVED
    Incident (any role): mid-flow state -> STOCK_REQUESTED with a red ticket.

Every transition: (1) checks the user's role, (2) checks the current state, (3) runs its guard,
(4) applies side effects, (5) writes an Event (who, when, what), (6) updates progress_pct.
Callers commit the session.
"""
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Callable

from sqlmodel import Session, select

from . import constants
from . import models as m
from .config import settings
from .engines.m1_compat import check_kit
from .seed import BOX_COLORS, PROGRESS
from .services.bus import notify, publish

ALL_ROLES = {"pm", "wh1", "wh2", "purchasing", "commercial", "hr", "crew", "tech_eng", "tech_mgr", "admin", "finance"}
MID_FLOW = {"STOCK_REQUESTED", "PARTIAL_PICKED", "MERGED", "DISPATCH_APPROVED", "LOADED", "ON_SITE", "INSTALLED"}
ACTIVE = MID_FLOW | {"NEW", "DATE_PROPOSED", "ACCEPTED"}


class TransitionError(Exception):
    """Raised with a human message: what is wrong and what to do."""

    def __init__(self, message: str, reasons: list[str] | None = None, status: int = 409):
        super().__init__(message)
        self.message, self.reasons, self.status = message, reasons or [], status


@dataclass
class T:
    frm: set[str]
    to: str
    roles: set[str]
    label: str


TRANSITIONS: dict[str, T] = {
    "propose_date": T({"NEW", "DATE_PROPOSED"}, "DATE_PROPOSED", {"pm"}, "Propose launch date"),
    "accept": T({"DATE_PROPOSED"}, "ACCEPTED", {"pm"}, "Accept"),
    "request_stock": T({"ACCEPTED"}, "STOCK_REQUESTED", {"pm"}, "Send to warehouses"),
    "first_cart_approved": T({"STOCK_REQUESTED"}, "PARTIAL_PICKED", {"wh1", "wh2"}, "First cart approved"),
    "carts_merged": T({"PARTIAL_PICKED"}, "MERGED", {"wh1", "wh2"}, "Carts merged"),
    "approve_dispatch": T({"MERGED"}, "DISPATCH_APPROVED", {"pm"}, "Approve dispatch"),
    "load": T({"DISPATCH_APPROVED"}, "LOADED", {"crew", "pm"}, "Departure check"),
    "arrive": T({"LOADED"}, "ON_SITE", {"crew"}, "Arrive on site"),
    "finish_install": T({"ON_SITE"}, "INSTALLED", {"crew"}, "Back at warehouse"),
    "final_check": T({"INSTALLED"}, "DONE", {"pm"}, "Final check and payment"),
    "start_after_sales": T({"DONE"}, "AFTER_SALES", {"pm"}, "Start after-sales"),
    "archive": T({"AFTER_SALES"}, "ARCHIVED", {"pm"}, "Archive"),
    "raise_incident": T(MID_FLOW, "STOCK_REQUESTED", ALL_ROLES, "Raise incident"),
    "redispatch": T({"DISPATCH_APPROVED"}, "MERGED", {"pm"}, "Re-dispatch (vehicle unavailable)"),
}
SYSTEM_ACTIONS = {"first_cart_approved", "carts_merged", "start_after_sales", "redispatch"}


# ---------------------------------------------------------------- helpers
def items_by_sku(s: Session) -> dict[str, m.Item]:
    return {i.sku: i for i in s.exec(select(m.Item)).all()}


def project_lines(s: Session, pid: str) -> dict[str, int]:
    return {ln.sku: ln.qty for ln in s.exec(select(m.ProjectLine).where(m.ProjectLine.project_id == pid)).all()}


def template_lines(s: Session, tid: str) -> dict[str, int]:
    return {b.sku: b.qty for b in s.exec(select(m.BomTemplateLine).where(m.BomTemplateLine.template_id == tid)).all()}


def compat(s: Session, p: m.Project, lines: dict[str, int] | None = None):
    """Run M1 on a project's kit (default: its planned lines)."""
    return check_kit(lines if lines is not None else project_lines(s, p.project_id), items_by_sku(s),
                     template_lines(s, p.template_id), constants.get_all(s))


def current_carts(s: Session, p: m.Project) -> list[m.Cart]:
    """Carts of the current pick round (normal round, or the open incident ticket's round)."""
    q = select(m.Cart).where(m.Cart.project_id == p.project_id)
    q = q.where(m.Cart.ticket_id == p.ticket_id) if p.ticket_id else q.where(m.Cart.ticket_id.is_(None))
    return list(s.exec(q).all())


def picked_kit(s: Session, p: m.Project) -> dict[str, int]:
    """What actually left the shelves in the normal round (used by the departure check)."""
    kit: dict[str, int] = {}
    for c in s.exec(select(m.Cart).where(m.Cart.project_id == p.project_id, m.Cart.ticket_id.is_(None))).all():
        for ln in s.exec(select(m.CartLine).where(m.CartLine.cart_id == c.id)).all():
            if ln.direction == "retrieve":
                kit[ln.sku] = kit.get(ln.sku, 0) + ln.qty_picked
    return kit


def active_dispatch(s: Session, pid: str, statuses=("approved",)) -> m.Dispatch | None:
    return s.exec(select(m.Dispatch).where(m.Dispatch.project_id == pid, m.Dispatch.status.in_(statuses))
                  .order_by(m.Dispatch.id.desc())).first()


def next_box_color(s: Session) -> str:
    """Least-used colour among cards currently in flow -> unique while there are <= 8 merged cards."""
    in_use = [p.box_color for p in s.exec(select(m.Project).where(m.Project.state.in_(MID_FLOW))).all() if p.box_color]
    return min(BOX_COLORS, key=lambda c: (in_use.count(c), list(BOX_COLORS).index(c)))


def create_carts(s: Session, p: m.Project, lines: dict[str, int], ticket_id: str | None = None):
    """One cart per warehouse that has lines. Stock managers only ever see the project ID."""
    items = items_by_sku(s)
    by_wh: dict[str, list[tuple[str, int]]] = {}
    for sku, q in lines.items():
        if q > 0:
            by_wh.setdefault(items[sku].warehouse, []).append((sku, q))
    for wh, lst in sorted(by_wh.items()):
        c = m.Cart(project_id=p.project_id, warehouse=wh, ticket_id=ticket_id)
        s.add(c)
        s.flush()
        for sku, q in lst:
            s.add(m.CartLine(cart_id=c.id, sku=sku, qty_needed=q))
        role = "wh1" if wh == "W1" else "wh2"
        notify(s, f"New pick request {p.project_id}" + (" (incident ticket)" if ticket_id else ""),
               f"{len(lst)} lines to pick", to_role=role, kind="blocked" if ticket_id else "info",
               project_id=p.project_id)


def log(s: Session, p: m.Project | None, typ: str, user_id: str, detail: str = "", frm=None, to=None):
    s.add(m.Event(project_id=p.project_id if p else None, type=typ, user_id=user_id, detail=detail,
                  from_state=frm, to_state=to))


# ---------------------------------------------------------------- guards + side effects
# Each takes (s, project, user, kw) and returns an event detail string, or raises TransitionError.

def _propose_date(s, p, user, kw):
    d = kw.get("launch_date")
    if not isinstance(d, date):
        raise TransitionError("Pick a launch date.", status=422)
    if d < m.today():
        raise TransitionError("Launch date is in the past. Pick today or later.", status=422)
    delayed = p.state == "DATE_PROPOSED"
    p.launch_date, p.idle_alerts_sent = d, 0
    r = s.exec(select(m.InstallRequest).where(m.InstallRequest.project_id == p.project_id)).first()
    if r:  # the client confirms the date on the tracking page
        p.client_date = "proposed"
        from .services.requests_flow import event
        event(s, r, f"We propose to install your system on {d:%a %d %b}. Accept the date or propose another one below.", user.employee_id)
    return ("Delayed to " if delayed else "Launch date proposed: ") + f"{d:%a %d %b}"


def _accept(s, p, user, kw):
    if p.client_date in ("proposed", "other"):
        raise TransitionError("The client has not accepted the proposed date yet. Wait for the answer or propose another date.")
    r = compat(s, p)
    if not r.ok:
        raise TransitionError("Kit is not compatible. Fix the materials before accepting.", r.reasons)
    return "Accepted. M1 compatibility passed."


def _request_stock(s, p, user, kw):
    from .services.grouping import planning_block
    why = planning_block(s, p)
    if why:
        raise TransitionError(why, [why])
    if p.steg_status != "approved":
        raise TransitionError("STEG approval is pending. The card cannot go to the warehouses until STEG "
                              "approves (rule R11).", ["R11 STEG approval pending"])
    r = compat(s, p)
    if not r.ok:
        raise TransitionError("Kit is not compatible.", r.reasons)
    create_carts(s, p, project_lines(s, p.project_id))
    uid = f"04:K{p.project_id[1:]}:C3"  # kit tag stuck on the box at labelling time
    if not s.get(m.RfidTag, uid):
        s.add(m.RfidTag(uid=uid, kind="kit", ref=p.project_id))
    return "Pick requests sent to W1 and W2 (project ID only)."


def _first_cart(s, p, user, kw):
    carts = current_carts(s, p)
    if not any(c.status == "approved" for c in carts):
        raise TransitionError("No cart approved yet.")
    return f"{kw.get('warehouse', '')} cart approved".strip()


def _merged(s, p, user, kw):
    carts = current_carts(s, p)
    if not carts or any(c.status != "approved" for c in carts):
        raise TransitionError("All carts must be approved before merging.")
    if not p.box_color:
        p.box_color = next_box_color(s)
    return f"Carts merged. Box colour: {p.box_color}" + (f", ticket {p.ticket_id}" if p.ticket_id else "")


def _approve_dispatch(s, p, user, kw):
    dsp = s.get(m.Dispatch, kw.get("dispatch_id")) if kw.get("dispatch_id") else \
        active_dispatch(s, p.project_id, ("proposed",))
    reuse = None
    if not dsp and p.ticket_id:
        reuse = active_dispatch(s, p.project_id)  # after an incident: same crew and vehicle
        dsp = reuse
    if not dsp or dsp.project_id != p.project_id or (dsp.status != "proposed" and not reuse):
        raise TransitionError("No dispatch proposal for this project. Run dispatch planning first.")
    crew = s.exec(select(m.DispatchCrew).where(m.DispatchCrew.dispatch_id == dsp.id)).all()
    if not any(c.is_driver for c in crew):
        raise TransitionError("The proposal has no driver.")
    dsp.status = "approved"
    veh = s.get(m.Vehicle, dsp.vehicle_id)
    import json as _json
    n = len(s.exec(select(m.DeliveryNote)).all()) + 1
    bl = m.DeliveryNote(number=f"BL-{dsp.date:%Y}-{n:04d}", project_id=p.project_id, dispatch_id=dsp.id, created_by=user.employee_id,
                        lines=_json.dumps(project_lines(s, p.project_id)), box_color=p.box_color)
    s.add(bl)
    names = ", ".join(s.get(m.Employee, c.employee_id).name + (" (driver)" if c.is_driver else "") for c in crew)
    for c in crew:
        notify(s, f"New mission {dsp.date:%a %d %b}", f"Project {p.project_id}, vehicle {veh.plate_fake}",
               to_user=c.employee_id, project_id=p.project_id, link="/crew")
    return f"Vehicle {veh.plate_fake} ({veh.model}), crew: {names}, trip {dsp.trip_id}. Delivery note {bl.number}"


def _load(s, p, user, kw):
    """Departure check: crew, vehicle and kit tags scanned + all carts approved + M1 on what was picked."""
    dsp = active_dispatch(s, p.project_id)
    if not dsp:
        raise TransitionError("No approved dispatch.")
    missing = []
    scans = set(kw.get("scanned_refs", []))
    crew = s.exec(select(m.DispatchCrew).where(m.DispatchCrew.dispatch_id == dsp.id)).all()
    for c in crew:
        if c.employee_id not in scans:
            missing.append(f"crew card {c.employee_id}")
    if dsp.vehicle_id not in scans:
        missing.append(f"vehicle tag {dsp.vehicle_id}")
    if p.project_id not in scans:
        missing.append(f"kit tag {p.project_id}")
    if any(c.status != "approved" for c in current_carts(s, p)):
        missing.append("all carts approved")
    if missing:
        raise TransitionError("Departure check failed. Missing: " + ", ".join(missing) + ".", missing)
    r = compat(s, p, picked_kit(s, p))
    if not r.ok:
        raise TransitionError("Loaded kit is not compatible. Do not leave.", r.reasons)
    return f"Departure check passed: {len(crew)} crew, vehicle {dsp.vehicle_id}, kit {p.project_id}"


def _arrive(s, p, user, kw):
    dsp = active_dispatch(s, p.project_id)
    if not dsp or not dsp.departed_at:
        raise TransitionError("Record the departure time first.")
    from .models import utcnow
    dsp.arrived_at = utcnow()
    dsp.arrived_lat, dsp.arrived_lon = kw.get("lat"), kw.get("lon")
    gps = f" at {kw['lat']:.5f}, {kw['lon']:.5f}" if kw.get("lat") is not None else " (no GPS consent)"
    return "Arrived on site" + gps


def _finish(s, p, user, kw):
    kinds = {ph.kind for ph in s.exec(select(m.Photo).where(m.Photo.project_id == p.project_id)).all()}
    dsp = active_dispatch(s, p.project_id)
    from .services.admin_file import latest_test
    t = latest_test(s, p.project_id)
    missing = [x for x, ok in (("before photo", "before" in kinds), ("after photo", "after" in kinds),
                               ("install timer stopped", dsp and dsp.install_finished_at),
                               ("electrical tests passed", t is not None and t.ok)) if not ok]
    if missing:
        raise TransitionError("Cannot finish yet. Missing: " + ", ".join(missing) + ".", missing)
    from .models import utcnow
    dsp.returned_at = utcnow()
    if p.ticket_id:
        inc = s.get(m.Incident, p.ticket_id)
        if inc:
            inc.status = "closed"
        p.ticket_id = None
    return "Installation finished, crew back at warehouse"


def _final_check(s, p, user, kw):
    from .services.admin_file import done_steps
    if "meter_installed" not in done_steps(s, p.project_id):
        raise TransitionError("STEG reception and the meter installation must be recorded first (administrative file).", status=409)
    from .services.finance import recompute, totals
    recompute(s, p)
    if p.payment_pct < 100:
        t = totals(s, p)
        raise TransitionError(f"The balance is not validated yet: {t['outstanding_tnd']:.0f} TND outstanding. Finance must validate the payment first.", status=409)
    p.remaining_paid = True
    dsp = active_dispatch(s, p.project_id)
    if dsp:
        dsp.status = "done"
    months = int(constants.get_all(s)["warranty_months"])
    t = m.today()
    y, mo = divmod(t.month - 1 + months, 12)
    p.warranty_end = date(t.year + y, mo + 1, min(t.day, 28))
    return f"Final check passed. Payments complete (validated by finance). Warranty until {p.warranty_end}"


def _after_sales(s, p, user, kw):
    return f"After-sales until {p.warranty_end}"


def _archive(s, p, user, kw):
    if p.warranty_end and p.warranty_end > m.today() and not (settings.demo_mode and kw.get("demo_override")):
        raise TransitionError(f"Warranty runs until {p.warranty_end}. The card stays in after-sales until then.")
    return "Archived" + (" (manager override, warranty still running)" if kw.get("demo_override") else "")


def _incident(s, p, user, kw):
    typ = (kw.get("type") or "").strip()
    if not typ:
        raise TransitionError("Say what happened (incident type).", status=422)
    n = len(s.exec(select(m.Incident).where(m.Incident.incident_id.startswith("TK"))).all()) + 1
    tid = f"TK{n:03d}"
    s.add(m.Incident(incident_id=tid, project_id=p.project_id, date=m.today(), type=typ,
                     description=kw.get("description", ""), status="open", raised_by=user.employee_id,
                     is_simulated=False))
    dsp = active_dispatch(s, p.project_id)
    if dsp:  # the trip restarts after the re-pick: clear trip timestamps (photos are kept)
        dsp.departed_at = dsp.arrived_at = dsp.install_started_at = dsp.install_finished_at = None
    lines = kw.get("lines") or project_lines(s, p.project_id)
    p.ticket_id = tid
    s.flush()
    create_carts(s, p, lines, ticket_id=tid)
    notify(s, f"Incident {tid} on {p.project_id}", typ, to_role="pm", kind="blocked", project_id=p.project_id)
    keep = " Crew stays assigned." if dsp else ""
    return f"Red ticket {tid}: {typ}. Back to stock request for {sum(lines.values())} units.{keep}"


GUARDS: dict[str, Callable] = {
    "propose_date": _propose_date, "accept": _accept, "request_stock": _request_stock,
    "first_cart_approved": _first_cart, "carts_merged": _merged, "approve_dispatch": _approve_dispatch,
    "load": _load, "arrive": _arrive, "finish_install": _finish, "final_check": _final_check,
    "start_after_sales": _after_sales, "archive": _archive, "raise_incident": _incident,
    "redispatch": lambda s, p, user, kw: f"Dispatch cancelled: {kw.get('reason', 'vehicle unavailable')}. Re-planning.",
}


def allowed_actions(p: m.Project, role: str) -> list[dict]:
    return [{"action": a, "label": t.label} for a, t in TRANSITIONS.items()
            if p.state in t.frm and role in t.roles and a not in SYSTEM_ACTIONS]


def transition(s: Session, p: m.Project, action: str, user: m.Employee, **kw) -> m.Event:
    t = TRANSITIONS.get(action)
    if not t:
        raise TransitionError(f"Unknown action {action}.", status=400)
    if user.app_role not in t.roles:
        raise TransitionError(f"'{t.label}' is not available for your role.", status=403)
    if p.state not in t.frm:
        raise TransitionError(f"'{t.label}' is not possible while the card is {p.state}.")
    detail = GUARDS[action](s, p, user, kw)
    frm = p.state
    p.state = t.to
    p.progress_pct = PROGRESS[t.to]
    p.state_since = m.utcnow()
    ev = m.Event(project_id=p.project_id, type="incident" if action == "raise_incident" else "transition",
                 user_id=user.employee_id, from_state=frm, to_state=t.to, detail=detail)
    s.add(ev)
    s.flush()
    publish("project", {"project_id": p.project_id, "state": p.state, "progress_pct": p.progress_pct,
                        "event": detail}, to_role="*")
    # DONE is immediately followed by after-sales (one click for the manager, two events in the log).
    if action == "final_check":
        transition(s, p, "start_after_sales", user)
    return ev


# ---------------------------------------------------------------- idle alert (polled by a background task)
def check_idle(s: Session) -> int:
    c = constants.get_all(s)
    minutes = c["idle_alert_minutes_test"] if settings.demo_mode else c["idle_alert_minutes"]
    limit = m.utcnow() - timedelta(minutes=minutes)
    sent = 0
    for p in s.exec(select(m.Project).where(m.Project.state == "DATE_PROPOSED", m.Project.state_since < limit,
                                            m.Project.idle_alerts_sent < 1, m.Project.is_simulated == False)).all():  # noqa: E712
        p.idle_alerts_sent += 1
        notify(s, f"{p.project_id} is waiting for your decision",
               f"Launch date {p.launch_date:%a %d %b} proposed {int(minutes)} min ago. Accept or delay.",
               to_role="pm", kind="risk", project_id=p.project_id)
        log(s, p, "idle_alert", "system", f"Idle in DATE_PROPOSED for more than {int(minutes)} min")
        sent += 1
    s.commit()
    return sent
