"""STEG / ANME administrative file of a project, and the commissioning tests.

Before launch: documents complete -> file submitted to STEG -> STEG approval (R11: no warehouses before it).
After installation: tests passed (crew) -> reception requested -> STEG reception passed -> bidirectional meter
installed. The final check needs the meter; the client sees every step on the tracking page.
"""
import json

from sqlmodel import Session, select

from .. import constants
from .. import models as m
from ..state_machine import TransitionError, log

STEPS = [
    ("file_ready", "Documents complete (CIN, ownership, STEG bill)"),
    ("submitted", "File submitted to STEG"),
    ("steg_approved", "STEG approval received"),
    ("reception_requested", "STEG reception requested"),
    ("reception_passed", "STEG reception passed"),
    ("meter_installed", "Bidirectional meter installed"),
]
KEYS = [k for k, _ in STEPS]
AFTER_INSTALL = {"reception_requested", "reception_passed", "meter_installed"}


def done_steps(s: Session, pid: str) -> dict[str, m.AdminStep]:
    return {a.step: a for a in s.exec(select(m.AdminStep).where(m.AdminStep.project_id == pid)).all()}


def latest_test(s: Session, pid: str) -> m.TestReport | None:
    return s.exec(select(m.TestReport).where(m.TestReport.project_id == pid).order_by(m.TestReport.id.desc())).first()


def view(s: Session, p: m.Project) -> dict:
    done = done_steps(s, p.project_id)
    nxt = next((k for k in KEYS if k not in done), None)
    t = latest_test(s, p.project_id)
    return {"steps": [{"key": k, "label": lbl, "done_at": done[k].done_at if k in done else None,
                       "by": done[k].user_id if k in done else None, "note": done[k].note if k in done else ""} for k, lbl in STEPS],
            "next": nxt, "can_do_next": bool(nxt) and (nxt not in AFTER_INSTALL or (p.state == "INSTALLED" and bool(t and t.ok))),
            "test": test_view(t)}


def test_view(t: m.TestReport | None) -> dict | None:
    if not t:
        return None
    return {"ts": t.ts, "ok": t.ok, "dc_voltage_v": t.dc_voltage_v, "insulation_mohm": t.insulation_mohm, "earth_ohm": t.earth_ohm,
            "checks": json.loads(t.checks), "reasons": json.loads(t.reasons), "user_id": t.user_id}


def mark(s: Session, p: m.Project, step: str, user: m.Employee, note: str = "") -> m.AdminStep:
    if step not in KEYS:
        raise TransitionError("Unknown step.", status=404)
    done = done_steps(s, p.project_id)
    nxt = next((k for k in KEYS if k not in done), None)
    if step != nxt:
        raise TransitionError("Do the steps in order: " + dict(STEPS)[nxt] + " comes first." if nxt else "The file is complete.")
    if step in AFTER_INSTALL:
        t = latest_test(s, p.project_id)
        if p.state != "INSTALLED" or not (t and t.ok):
            raise TransitionError("STEG reception comes after the installation and passed electrical tests.")
    a = m.AdminStep(project_id=p.project_id, step=step, user_id=user.employee_id, note=note.strip()[:200])
    s.add(a)
    if step == "steg_approved":
        p.steg_status = "approved"
        s.flush()
        from . import grouping
        grouping.evaluate(s)
    log(s, p, "admin_file", user.employee_id, dict(STEPS)[step] + (f" ({a.note})" if a.note else ""))
    return a


def record_tests(s: Session, p: m.Project, user: m.Employee, dispatch_id: int, dc_voltage_v: float, insulation_mohm: float,
                 earth_ohm: float, checks: dict[str, bool]) -> m.TestReport:
    c = constants.get_all(s)
    reasons = []
    if not 0 < dc_voltage_v <= c["test_max_dc_v"]:
        reasons.append(f"DC string voltage {dc_voltage_v:g} V outside 0–{c['test_max_dc_v']:g} V.")
    if insulation_mohm < c["test_min_insulation_mohm"]:
        reasons.append(f"Insulation {insulation_mohm:g} MΩ below {c['test_min_insulation_mohm']:g} MΩ: find the damaged cable or connector.")
    if earth_ohm > c["test_max_earth_ohm"]:
        reasons.append(f"Earth resistance {earth_ohm:g} Ω above {c['test_max_earth_ohm']:g} Ω: improve the earth connection.")
    names = {"polarity": "DC polarity", "earthing": "frames and rails earthed", "labels": "warning labels fixed", "inverter_on": "inverter running on the grid"}
    reasons += [f"Not checked: {names[k]}." for k in names if not checks.get(k)]
    t = m.TestReport(project_id=p.project_id, dispatch_id=dispatch_id, user_id=user.employee_id, dc_voltage_v=dc_voltage_v,
                     insulation_mohm=insulation_mohm, earth_ohm=earth_ohm, checks=json.dumps({k: bool(checks.get(k)) for k in names}),
                     ok=not reasons, reasons=json.dumps(reasons))
    s.add(t)
    log(s, p, "tests", user.employee_id, "Electrical tests passed" if t.ok else "Electrical tests failed: " + " ".join(reasons))
    return t
