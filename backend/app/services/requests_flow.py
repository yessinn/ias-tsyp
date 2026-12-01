"""Client request flow, from the portal to a project.

SUBMITTED (15%) -> manager's primary acceptance:
   <= survey_radius_km from Sfax -> SURVEY_SCHEDULED (25%): a technical engineer visits
   >  survey_radius_km            -> CHATBOT (25%): the client answers the agent
-> INFO_COMPLETE (35%) -> automatic sizing (M8) -> KIT_PROPOSED (40%)
-> technical manager approves -> QUOTE_SENT (43%): quotation (M9) on the client's page
-> client accepts (financing + typed name as signature) -> project created (45% and up, then the project's own progress)
REJECTED: declined by the manager, with a reason shown to the client. DECLINED: the client declined the quotation.
"""
import json
import secrets
from types import SimpleNamespace
from datetime import date, datetime, timedelta

from sqlmodel import Session, select

from .. import constants
from .. import models as m
from ..engines.m1_compat import check_kit
from ..engines.m3_dispatch import W1, road_km
from ..engines.m8_sizing import size
from ..engines.m9_quote import quote as price
from ..state_machine import TransitionError, items_by_sku
from .bus import notify

REQUEST_PROGRESS = {"SUBMITTED": 15, "SURVEY_SCHEDULED": 25, "CHATBOT": 25, "INFO_COMPLETE": 35, "KIT_PROPOSED": 40,
                    "QUOTE_SENT": 43, "REJECTED": 0, "DECLINED": 0}
# Client-facing stage once the request became a project (project state -> % and label)
PROJECT_STAGE = {
    "NEW": (45, "plan", "Planning your installation date"), "DATE_PROPOSED": (47, "plan", "Planning your installation date"),
    "ACCEPTED": (50, "plan", "Installation date confirmed"), "STOCK_REQUESTED": (55, "warehouse", "Preparing your materials in our warehouses"),
    "PARTIAL_PICKED": (62, "warehouse", "Preparing your materials in our warehouses"), "MERGED": (70, "warehouse", "Your materials are ready"),
    "DISPATCH_APPROVED": (75, "truck", "Team and truck assigned"), "LOADED": (80, "truck", "Our team is on the way"),
    "ON_SITE": (88, "install", "Installing your solar system"), "INSTALLED": (95, "install", "Installation finished, final checks"),
    "DONE": (100, "done", "Your solar system is running"), "AFTER_SALES": (100, "done", "Your solar system is running"),
    "ARCHIVED": (100, "done", "Your solar system is running"),
}
REQUEST_STAGE = {
    "SUBMITTED": ("review", "Waiting for primary acceptance"), "SURVEY_SCHEDULED": ("engineers", "Our technical engineers are coming"),
    "CHATBOT": ("chat", "Tell us about your home"), "INFO_COMPLETE": ("design", "Designing your solar system"),
    "KIT_PROPOSED": ("design", "Our technical manager is reviewing your system"), "REJECTED": ("rejected", "Request declined"),
    "QUOTE_SENT": ("design", "Your quotation is ready"), "DECLINED": ("rejected", "Quotation declined"),
}

REQUIRED = {
    "consumption": ["monthly_kwh", "increase_pct"],
    "property": ["address", "roof_type", "length_m", "width_m", "age_years", "condition", "shading"],
    "electrical": ["phase", "main_breaker_a"],
    "preferences": ["system", "inverter_location"],
    "documents": ["ownership", "cin", "steg"],
}


def jl(s: str, default):
    try:
        return json.loads(s)
    except Exception:
        return default


def event(s: Session, r: m.InstallRequest, text: str, user_id: str = "system", public: bool = True):
    s.add(m.RequestEvent(request_id=r.request_id, text=text, user_id=user_id, public=public))
    r.updated_at = m.utcnow()


def create(s: Session, name: str, phone: str, address: str, lat: float, lon: float) -> m.InstallRequest:
    n = len(s.exec(select(m.InstallRequest)).all()) + 1
    r = m.InstallRequest(request_id=f"R{n:04d}", tracking_code=secrets.token_urlsafe(8).replace("-", "x").replace("_", "y")[:10].upper(),
                         name=name.strip(), phone=phone.strip(), address=address.strip(), lat=lat, lon=lon,
                         distance_km=round(road_km(W1, (lat, lon)), 1))
    s.add(r)
    s.flush()
    event(s, r, "Request received. Our team will review it shortly.", "client")
    notify(s, f"New installation request {r.request_id}", f"{r.name}, {r.distance_km:.0f} km from Sfax", to_role="pm", kind="info",
           link=f"/pm/requests?open={r.request_id}")
    return r


def accept(s: Session, r: m.InstallRequest, user: m.Employee, engineer_id: str | None, visit_at: datetime | None):
    if r.status != "SUBMITTED":
        raise TransitionError("Only a new request can be accepted.")
    radius = constants.get_all(s)["survey_radius_km"]
    if r.distance_km <= radius:
        eng = s.get(m.Employee, engineer_id) if engineer_id else None
        if not eng or eng.app_role != "tech_eng":
            raise TransitionError(f"The site is {r.distance_km:.0f} km from Sfax (≤ {radius:.0f} km): choose a technical engineer for the visit.", status=422)
        if not visit_at or visit_at < m.utcnow() - timedelta(minutes=5):
            raise TransitionError("Choose a visit date and time in the future.", status=422)
        r.channel, r.status, r.engineer_id, r.visit_at = "survey", "SURVEY_SCHEDULED", eng.employee_id, visit_at
        event(s, r, f"Request accepted. Technical engineer {eng.name.split()[0]} will visit on {visit_at:%a %d %b at %H:%M}.", user.employee_id)
        notify(s, f"Site visit {r.request_id} on {visit_at:%a %d %b %H:%M}", f"{r.name}, {r.address or 'see map'}", to_user=eng.employee_id,
               link=f"/visits?open={r.request_id}")
    else:
        r.channel, r.status = "chatbot", "CHATBOT"
        event(s, r, f"Request accepted. Your site is {r.distance_km:.0f} km from Sfax: our assistant will collect the information online.", user.employee_id)
        from .chatbot import start
        start(s, r)


def reject(s: Session, r: m.InstallRequest, user: m.Employee, reason: str):
    if r.status not in ("SUBMITTED", "SURVEY_SCHEDULED", "CHATBOT", "INFO_COMPLETE", "KIT_PROPOSED"):
        raise TransitionError("This request can no longer be declined.")
    r.status, r.note = "REJECTED", reason
    event(s, r, f"Request declined: {reason}", user.employee_id)


def validate(info: dict) -> list[dict]:
    """Rule checks on the 5 blocks. Each result: {block, ok, note, method}."""
    out = []
    def add(block, ok, note): out.append({"block": block, "ok": ok, "note": note, "method": "rule"})
    for block, keys in REQUIRED.items():
        miss = [k for k in keys if info.get(block, {}).get(k) in (None, "", [])]
        if miss:
            add(block, False, f"Missing: {', '.join(miss)}.")
    months = info.get("consumption", {}).get("monthly_kwh", [])
    if months:
        ok = len(months) == 12 and all(20 <= float(x) <= 5000 for x in months)
        add("consumption", ok, "12 monthly values between 20 and 5 000 kWh." if ok else "Need 12 monthly values between 20 and 5 000 kWh.")
    p = info.get("property", {})
    if p.get("length_m") and p.get("width_m"):
        ok = 2 <= float(p["length_m"]) <= 60 and 2 <= float(p["width_m"]) <= 60
        add("property", ok, f"Roof {p['length_m']} × {p['width_m']} m." if ok else "Roof dimensions must be between 2 and 60 m.")
    if p.get("roof_type") and p["roof_type"] not in ("concrete", "tile", "metal", "other"):
        add("property", False, "Roof type must be concrete, tile, metal or other.")
    e = info.get("electrical", {})
    if e.get("phase") and e["phase"] not in ("single", "three"):
        add("electrical", False, "Connection must be single-phase or three-phase.")
    if e.get("main_breaker_a"):
        a = float(e["main_breaker_a"])
        add("electrical", 10 <= a <= 100, f"Main breaker {a:.0f} A." if 10 <= a <= 100 else "Main breaker rating must be 10–100 A.")
    if info.get("preferences", {}).get("system") not in (None, "", "grid"):
        add("preferences", False, "Only grid-connected systems are installed.")
    return out


def complete_info(s: Session, r: m.InstallRequest, info: dict, user_id: str, extra_checks: list[dict] | None = None):
    """Store the 5 blocks, run rule checks, size the kit. Moves to KIT_PROPOSED when everything passes."""
    checks = validate(info) + (extra_checks or [])
    r.info, r.checks = json.dumps(info), json.dumps(checks)
    failed = [c for c in checks if not c["ok"]]
    if failed:
        raise TransitionError("Some information is missing or invalid.", [f"{c['block']}: {c['note']}" for c in failed], status=422)
    r.status = "INFO_COMPLETE"
    event(s, r, "All information received. We are designing your solar system.", user_id)
    c = constants.get_all(s)
    sz = size(info, c)
    if sz.ok:
        items = items_by_sku(s)
        chk = check_kit(sz.lines, items, sz.lines, c)
        sz.reasons.append("Compatibility check (M1): " + ("passed." if chk.ok else "; ".join(chk.reasons)))
    r.kit = json.dumps(sz.as_dict())
    r.status = "KIT_PROPOSED"
    event(s, r, f"Proposed system: {sz.kwp} kWp. Our technical manager is reviewing it." if sz.ok
          else "Your system needs a custom design. Our technical manager will contact you.", "system")
    notify(s, f"Kit to review {r.request_id}", f"{sz.kwp} kWp, {r.name}" if sz.ok else "Custom design needed", to_role="tech_mgr",
           link=f"/reviews?open={r.request_id}")


def approve(s: Session, r: m.InstallRequest, user: m.Employee) -> dict:
    """Technical manager approves the automatic kit: the quotation (M9) goes to the client (QUOTE_SENT)."""
    if r.status != "KIT_PROPOSED":
        raise TransitionError("Only a proposed kit can be approved.")
    kit = jl(r.kit, {})
    if not kit.get("ok"):
        raise TransitionError("The automatic sizing failed. Return the request for more information.")
    q = price(kit["lines"], items_by_sku(s), kit["kwp"], kit["production_kwh"], constants.get_all(s))
    q["sent_at"] = m.utcnow().isoformat(timespec="minutes")
    r.quote, r.status = json.dumps(q), "QUOTE_SENT"
    event(s, r, f"Your quotation is ready: {q['total_tnd']:.0f} TND incl. VAT for {kit['kwp']} kWp. Review it below and accept it to start the project.",
          user.employee_id)
    notify(s, f"Quotation sent for {r.request_id}", f"{kit['kwp']} kWp, {q['total_tnd']:.0f} TND incl. VAT, waiting for the client", to_role="pm",
           link=f"/pm/requests?open={r.request_id}")
    return q


def _same_name(a: str, b: str) -> bool:
    norm = lambda x: " ".join(x.lower().replace("-", " ").split())  # noqa: E731
    return norm(a) == norm(b)


def accept_quote(s: Session, r: m.InstallRequest, financing: str, signed_name: str) -> m.Project:
    """The client accepts the quotation and the installation contract: the request becomes a project (state NEW)."""
    if r.status != "QUOTE_SENT":
        raise TransitionError("There is no quotation waiting for your answer.")
    q = jl(r.quote, {})
    if financing not in q.get("options", {}):
        raise TransitionError("Choose how you will pay: cash, bank loan or PROSOL.", status=422)
    sent = datetime.fromisoformat(q["sent_at"])
    if m.utcnow() > sent + timedelta(days=q["valid_days"]):
        raise TransitionError("This quotation has expired. Contact us for an updated one.")
    if not _same_name(signed_name, r.name):
        raise TransitionError(f"Type your full name exactly as on the request ({r.name}) to sign.", status=422)
    r.financing, r.signed_name, r.signed_at = financing, signed_name.strip(), m.utcnow()
    return create_project(s, r, q)


def decline_quote(s: Session, r: m.InstallRequest, reason: str):
    if r.status != "QUOTE_SENT":
        raise TransitionError("There is no quotation waiting for your answer.")
    r.status, r.note = "DECLINED", reason.strip()[:300]
    event(s, r, "You declined the quotation." + (f" Reason: {r.note}" if r.note else "") + " Thank you for your interest.")
    notify(s, f"Quotation declined: {r.request_id}", r.note or "No reason given", to_role="pm",
           link=f"/pm/requests?open={r.request_id}")


def create_project(s: Session, r: m.InstallRequest, q: dict) -> m.Project:
    from .admin_file import mark
    kit, info = jl(r.kit, {}), jl(r.info, {})
    items = items_by_sku(s)
    opt = q["options"][r.financing]
    pay_pct = 0  # counts only once finance validates the payments
    tpl = f"AUTO-{r.request_id}"
    for sku, n in kit["lines"].items():
        s.add(m.BomTemplateLine(template_id=tpl, sku=sku, qty=n))
    nc = len(s.exec(select(m.Client)).all()) + 1
    client = m.Client(client_id=f"C{nc:04d}", client_name=r.name, town=info.get("property", {}).get("address", r.address)[:40] or "—",
                      lat=r.lat, lon=r.lon, payment_pct=pay_pct, is_simulated=False)
    s.add(client)
    s.flush()
    last = s.exec(select(m.Project.project_id).order_by(m.Project.project_id.desc())).first()
    pid = f"A{int(last[1:]) + 1:05d}"
    p = m.Project(project_id=pid, client_id=client.client_id, town=client.town, lat=r.lat, lon=r.lon, template_id=tpl,
                  kwp=kit["kwp"], requested_date=m.today() + timedelta(days=21), payment_pct=pay_pct, steg_status="pending",
                  est_road_km_from_W1=r.distance_km,
                  est_load_weight_kg=round(sum(items[k].weight_kg * n for k, n in kit["lines"].items()), 1),
                  contract_value_tnd=round(q["total_tnd"]), is_simulated=False)
    s.add(p)
    s.flush()
    for sku, n in kit["lines"].items():
        s.add(m.ProjectLine(project_id=pid, sku=sku, qty=n))
    fin = {"cash": "cash", "bank": "bank loan", "prosol": "PROSOL Elec"}[r.financing]
    s.add(m.Event(project_id=pid, type="created", user_id="client", to_state="NEW",
                  detail=f"Created from request {r.request_id}; quotation {q['total_tnd']:.0f} TND accepted and signed by the client ({fin})"))
    docs = info.get("documents", {})
    if docs.get("cin") and docs.get("ownership"):
        mark(s, p, "file_ready", SimpleNamespace(employee_id="system"), "from the site study")
    from .finance import record
    kind, method = {"cash": ("deposit", "transfer"), "bank": ("bank_loan", "bank_loan"), "prosol": ("deposit", "transfer")}[r.financing]
    record(s, p, "client", opt["deposit_tnd"], kind, method, f"signature {r.request_id}", "expected at signature")
    if opt["subsidy_tnd"]:
        record(s, p, "client", opt["subsidy_tnd"], "subsidy", "prosol", "ANME PROSOL Elec", "paid by ANME after the STEG reception",
               notify_finance=False)
    r.project_id, r.status = pid, "APPROVED"
    event(s, r, f"Quotation accepted and signed ({fin}). Project {pid} is created; we now prepare your STEG file.")
    notify(s, f"New project {pid} from request {r.request_id}", f"Quotation accepted ({fin}), {kit['kwp']} kWp", to_role="pm", project_id=pid)
    from . import grouping
    grouping.evaluate(s)
    return p


def send_back(s: Session, r: m.InstallRequest, user: m.Employee, note: str):
    if r.status != "KIT_PROPOSED":
        raise TransitionError("Only a proposed kit can be sent back.")
    r.status = "SURVEY_SCHEDULED" if r.channel == "survey" else "CHATBOT"
    r.note = note
    event(s, r, f"More information is needed: {note}", user.employee_id)
    if r.channel == "chatbot":
        s.add(m.ChatMessage(request_id=r.request_id, sender="bot", text=f"Our technical manager needs more details: {note} Please answer here."))
        r.chat_step = 0
    elif r.engineer_id:
        notify(s, f"Visit {r.request_id} needs more information", note, to_user=r.engineer_id, link=f"/visits?open={r.request_id}")


def client_view(s: Session, r: m.InstallRequest) -> dict:
    from .admin_file import STEPS, done_steps
    p = s.get(m.Project, r.project_id) if r.project_id else None
    admin = None
    if p:
        pct, scene, label = PROJECT_STAGE.get(p.state, (45, "plan", "In progress"))
        done = done_steps(s, p.project_id)
        admin = [{"label": lbl, "done_at": done[k].done_at if k in done else None} for k, lbl in STEPS]
        if p.state in ("NEW", "DATE_PROPOSED", "ACCEPTED") and "steg_approved" not in done:
            label = "Your STEG file is being processed" if "submitted" in done else "We are preparing your STEG file"
        if p.state == "INSTALLED":
            pct, label = ((97, "STEG reception passed, the meter is being installed") if "reception_passed" in done else
                          (95, "Tests passed, waiting for the STEG reception") if "reception_requested" in done else
                          (93, "Installation finished, electrical tests passed"))
            if "meter_installed" in done:
                pct, label = 99, "Meter installed, final checks"
    else:
        scene, label = REQUEST_STAGE.get(r.status, ("review", r.status))
        pct = REQUEST_PROGRESS.get(r.status, 15)
    eng = s.get(m.Employee, r.engineer_id) if r.engineer_id else None
    kit = jl(r.kit, {})
    return {"tracking_code": r.tracking_code, "request_id": r.request_id, "first_name": r.name.split()[0], "status": r.status,
            "progress": pct, "scene": scene, "label": label, "channel": r.channel, "distance_km": r.distance_km,
            "visit_at": r.visit_at, "engineer": eng.name.split()[0] if eng else None, "project_id": r.project_id,
            "launch_date": p.launch_date if p else None, "kwp": kit.get("kwp"), "production_kwh": kit.get("production_kwh"),
            "coverage_pct": kit.get("coverage_pct"), "admin_file": admin,
            "quote": jl(r.quote, {}) or None,
            "proposed_date": p.launch_date if p and p.state == "DATE_PROPOSED" else None, "client_date": p.client_date if p else "",
            "messages": [{"id": x.id, "sender": x.sender, "text": x.text, "ts": x.ts} for x in s.exec(
                select(m.ProjectMessage).where(m.ProjectMessage.request_id == r.request_id).order_by(m.ProjectMessage.id))], "financing": r.financing or None, "signed_at": r.signed_at, "full_name": r.name if r.status == "QUOTE_SENT" else None,
            "events": [{"ts": e.ts, "text": e.text} for e in s.exec(select(m.RequestEvent).where(
                m.RequestEvent.request_id == r.request_id, m.RequestEvent.public == True).order_by(m.RequestEvent.ts))],  # noqa: E712
            "chat": [{"id": c.id, "sender": c.sender, "text": c.text, "ts": c.ts, "file": c.file_id} for c in s.exec(
                select(m.ChatMessage).where(m.ChatMessage.request_id == r.request_id).order_by(m.ChatMessage.id))]}


def staff_view(s: Session, r: m.InstallRequest) -> dict:
    eng = s.get(m.Employee, r.engineer_id) if r.engineer_id else None
    files = [f.model_dump() for f in s.exec(select(m.RequestFile).where(m.RequestFile.request_id == r.request_id))]
    return {**r.model_dump(exclude={"info", "checks", "kit", "quote"}), "info": jl(r.info, {}), "checks": jl(r.checks, []),
            "kit": jl(r.kit, {}), "quote": jl(r.quote, {}) or None, "engineer_name": eng.name if eng else None, "files": files,
            "progress": client_view(s, r)["progress"],
            "events": [e.model_dump() for e in s.exec(select(m.RequestEvent).where(m.RequestEvent.request_id == r.request_id).order_by(m.RequestEvent.ts))]}
