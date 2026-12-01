"""Request agent: fixed questions, every answer checked by rules and (when online) by Qwen3 on Groq.

The AI reads STEG bills (detects a SONEDE or other bill instead of a STEG electricity bill), extracts the
roof description and the connection, and checks that the panel photo shows an electrical panel.
ID cards and ownership papers are never sent to the AI: they are stored for the technical manager.
Without AI (offline or no key) the rule checks still run and the answer is marked "not verified automatically".
"""
import io
import json
import re
import uuid

from PIL import Image
from sqlmodel import Session

from .. import models as m
from ..config import settings
from ..state_machine import TransitionError
from . import faq, llm
from .requests_flow import complete_info, event, jl

STEPS = [
    ("bill", "file", "Please send a photo of your latest STEG electricity bill."),
    ("months", "text", "Thank you. Now type your electricity consumption for each of the last 12 months, in kWh, from your STEG bills (12 numbers, oldest first)."),
    ("increase", "text", "Do you expect your consumption to grow (new air conditioner, electric car…)? Give a percentage, or 0."),
    ("roof", "text", "Describe your roof: type (concrete, tile, metal), length and width in metres, age in years, condition, and any shading (trees, buildings)."),
    ("electrical", "text", "Is your STEG connection single-phase or three-phase, and what is the rating of your main breaker in amperes?"),
    ("panel", "file", "Please send a photo of your electrical panel (tableau électrique)."),
    ("location", "text", "Where should we install the inverter (garage, wall, technical room…)? We install grid-connected systems only."),
    ("ownership", "file", "Please send proof of ownership of the property, or the landlord's written authorisation."),
    ("cin", "file", "Please send a photo of your national ID card (CIN). It is only seen by our technical manager."),
    ("steg", "file_or_none", "Last step: send a STEG connection document (contract or subscription), or type 'none'."),
]
NUM = r"\d+(?:[.,]\d+)?"
QUOTE_URL = "https://greenpower.com.tn/#"
# A client asking for a quote / price, in English, French, Arabic or Tunisian (Latin or Arabic script).
QUOTE_RE = re.compile(r"\b(devis|quot(e|ation)|estimat|prix|price|pricing|tarif|co[uû]t|cost|combien|how much|budget|offre de prix|"
                      r"9adech|9addech|qadech|kadech|bkadech|b9adech|chhal|ch7al)\b|قداش|بقداش|سعر|ثمن|عرض سعر|تسعير|كم يكلف|شحال", re.I)


def wants_quote(text: str, kind: str, has_file: bool) -> bool:
    """True when the message asks for a quote rather than answering the question."""
    t = (text or "").strip()
    if not t or has_file:
        return False
    if QUOTE_RE.search(t):
        return True
    # unusual wording: ask the AI only for questions typed where a photo is expected
    if kind != "text" and t.endswith("?") and len(t) > 6:
        res = llm.ask_json('Is this client message asking for a price, a cost or a quote (devis) for a solar installation? '
                           'Any language. Return {"quote": true|false}', text=t)
        return bool(res and res.get("quote"))
    return False


def say(s: Session, r: m.InstallRequest, text: str):
    s.add(m.ChatMessage(request_id=r.request_id, sender="bot", text=text))


def start(s: Session, r: m.InstallRequest):
    r.chat_step = 0
    say(s, r, f"Hello {r.name.split()[0]}, I am the GPCOps assistant. I will collect the information our technical manager needs "
              f"to design your solar system. It takes about 5 minutes.")
    say(s, r, STEPS[0][2])


def _info(r) -> dict:
    return jl(r.info, {}) or {"consumption": {}, "property": {"address": r.address}, "electrical": {},
                              "preferences": {"system": "grid"}, "documents": {}}


def _checks(r) -> list:
    return jl(r.checks, [])


def _store_file(s, r, kind, data: bytes) -> tuple[m.RequestFile, str, str]:
    if len(data) > settings.max_photo_bytes:
        raise TransitionError("The file is larger than 5 MB. Send a smaller photo.", status=413)
    try:
        img = Image.open(io.BytesIO(data)); img.verify()
        ext = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}[img.format]
        mime = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}[img.format]
    except Exception:
        raise TransitionError("Please send a photo (JPEG, PNG or WebP).", status=415)
    settings.photo_dir.mkdir(parents=True, exist_ok=True)
    name = f"req_{uuid.uuid4().hex}{ext}"
    (settings.photo_dir / name).write_bytes(data)
    f = m.RequestFile(request_id=r.request_id, kind=kind, file_name=name)
    s.add(f); s.flush()
    return f, mime, ext


def handle(s: Session, r: m.InstallRequest, text: str, file: bytes | None) -> None:
    if r.status != "CHATBOT":
        raise TransitionError("The assistant is not open for this request.", status=409)
    key, kind, _q = STEPS[r.chat_step]
    info, checks = _info(r), _checks(r)
    fobj = None
    if file is not None:
        fobj, mime, _ = _store_file(s, r, key if key in ("bill", "panel", "ownership", "cin", "steg") else "other", file)
    s.add(m.ChatMessage(request_id=r.request_id, sender="client", text=text or ("Photo sent" if file else ""), file_id=fobj.id if fobj else None))
    if text and not file and ("?" in text or faq.intent(text) == "person"):
        reply, escalate = faq.answer(text, "Tell us about your home", 25)
        if reply:
            say(s, r, reply)
            if escalate:
                from .bus import notify
                notify(s, f"Message from {r.name.split()[0]} ({r.request_id})", text[:140], to_role="pm", link=f"/pm/requests?open={r.request_id}")
            say(s, r, f"Let's continue: {_q}")
            return
    if wants_quote(text, kind, file is not None):
        say(s, r, f"You can ask for a quote (devis) on our website: {QUOTE_URL}")
        say(s, r, f"Let's continue: {_q}")
        return

    def ok(note, method="rule"):
        checks.append({"block": key, "ok": True, "note": note, "method": method})
        return True

    def retry(msg):
        say(s, r, msg)
        return False

    done = False
    if kind == "file" or (kind == "file_or_none" and file):
        if not file:
            done = retry("Please attach a photo for this step (use the camera or file button).")
        elif key == "bill":
            res = llm.ask_json("You check documents for a Tunisian solar installer. Look at this bill photo. "
                               "issuer: STEG (electricity and gas), SONEDE (water) or other. kwh_this_period: the electricity "
                               "QUANTITY consumed on this bill (column 'Quantité' / 'الكمية', or 'consommation'), which is the "
                               "difference between the new and old meter index; never a meter index itself, an amount in dinars "
                               "or a reference number. Return "
                               '{"issuer": "STEG|SONEDE|other|unreadable", "is_electricity_bill": true|false, '
                               '"kwh_this_period": number|null}', image=file, mime=mime)
            if res and not (isinstance(res.get("kwh_this_period"), (int, float)) and 1 <= res["kwh_this_period"] <= 5000):
                res["kwh_this_period"] = None  # implausible for a household bill: do not show it
            if res is None:
                fobj.check_note = "Not verified automatically (AI unavailable)."
                done = ok("STEG bill received (not verified automatically).")
            elif str(res.get("issuer", "")).upper() != "STEG" or not res.get("is_electricity_bill"):
                fobj.check_ok, fobj.check_note = False, f"AI: issuer {res.get('issuer')}, electricity {res.get('is_electricity_bill')}"
                checks.append({"block": "bill", "ok": False, "note": fobj.check_note, "method": "ai"})
                who = res.get("issuer") or "another company"
                done = retry(f"This looks like a {who} bill{'' if res.get('is_electricity_bill') else ' (not electricity)'}, "
                             "not a STEG electricity bill. Please send your STEG electricity bill.")
            else:
                kwh = res.get("kwh_this_period")
                fobj.check_ok, fobj.check_note = True, f"AI: STEG electricity bill, {kwh or '?'} kWh this period"
                say(s, r, f"STEG electricity bill recognised: {kwh:g} kWh on this bill." if kwh else "STEG electricity bill recognised.")
                done = ok("STEG electricity bill recognised.", "ai")
        elif key == "panel":
            res = llm.ask_json('Does this photo show a residential electrical panel / breaker board? Return {"is_panel": true|false, "what": "short description"}',
                               image=file, mime=mime)
            if res is not None and not res.get("is_panel"):
                fobj.check_ok, fobj.check_note = False, f"AI: {res.get('what')}"
                done = retry(f"This photo seems to show {res.get('what') or 'something else'}, not an electrical panel. Please send a photo of your panel.")
            else:
                fobj.check_ok = res is not None
                fobj.check_note = "AI: electrical panel" if res else "Not verified automatically (AI unavailable)."
                done = ok("Electrical panel photo received.", "ai" if res else "rule")
        else:  # ownership, cin, steg: stored for the technical manager, never sent to the AI
            fobj.check_note = "Stored for the technical manager (personal document, not sent to AI)."
            info["documents"][key] = True
            done = ok(f"{key.upper() if key == 'cin' else key.capitalize()} document received.")
    elif kind == "file_or_none":
        if text.strip().lower() in ("none", "no", "non", "aucun", "rien"):
            info["documents"]["steg"] = True  # file to be completed at STEG; flagged for the manager
            checks.append({"block": "documents", "ok": True, "note": "No STEG document yet: GPC prepares the STEG file.", "method": "rule"})
            done = True
        else:
            done = retry("Send a photo of the STEG document, or type 'none'.")
    elif key == "months":
        vals = [float(x.replace(",", ".")) for x in re.findall(NUM, text)]
        if len(vals) != 12 or not all(20 <= v <= 5000 for v in vals):
            done = retry(f"I found {len(vals)} values. Please type exactly 12 monthly values in kWh, each between 20 and 5 000.")
        else:
            info["consumption"]["monthly_kwh"] = vals
            done = ok(f"12 months, {sum(vals):,.0f} kWh per year.".replace(",", " "))
    elif key == "increase":
        v = re.findall(NUM, text)
        pct = float(v[0].replace(",", ".")) if v else (0.0 if re.search(r"\b(no|non|none|aucun|aucune|rien|0)\b", text.lower()) else None)
        if pct is None or not 0 <= pct <= 200:
            done = retry("Please give a percentage between 0 and 200 (for example 10), or 0.")
        else:
            info["consumption"]["increase_pct"] = pct
            done = ok(f"Expected increase {pct:.0f}%.")
    elif key == "roof":
        res = llm.ask_json('Extract the roof description. Return {"roof_type": "concrete|tile|metal|other", "length_m": number|null, '
                           '"width_m": number|null, "age_years": number|null, "condition": "good|fair|poor|null", "shading": "none|partial|heavy|null"}', text=text)
        if res is None:  # rule fallback
            n = [float(x.replace(",", ".")) for x in re.findall(NUM, text)]
            low = text.lower()
            word = lambda *ws: any(w in low for w in ws)  # English or French answers
            res = {"roof_type": "concrete" if word("concrete", "béton", "beton", "dalle") else "tile" if word("tile", "tuile")
                   else "metal" if word("metal", "métal", "tôle", "tole", "bac acier") else "other",
                   "length_m": n[0] if len(n) > 0 else None, "width_m": n[1] if len(n) > 1 else None, "age_years": n[2] if len(n) > 2 else None,
                   "condition": "good" if word("good", "bon", "neuf", "new") else "fair" if word("fair", "moyen", "correct")
                   else "poor" if word("poor", "mauvais", "abîm", "fissur") else None,
                   "shading": "none" if word("no shad", "none", "aucun", "pas d'ombr", "sans ombr") else "heavy" if word("heavy", "beaucoup", "fort")
                   else "partial" if word("shad", "tree", "ombr", "arbre") else None}
            method = "rule"
        else:
            method = "ai"
        missing = [k for k in ("length_m", "width_m", "age_years", "condition", "shading") if res.get(k) in (None, "null", "")]
        if missing:
            done = retry(f"I still need: {', '.join(k.replace('_m', ' (m)').replace('_years', ' (years)') for k in missing)}. Please add them.")
        elif not (2 <= float(res["length_m"]) <= 60 and 2 <= float(res["width_m"]) <= 60):
            done = retry("The roof length and width must be between 2 and 60 m. Please check the values.")
        else:
            info["property"].update({k: res[k] for k in ("roof_type", "length_m", "width_m", "age_years", "condition", "shading")})
            done = ok(f"{res['roof_type'].capitalize()} roof {res['length_m']} × {res['width_m']} m, {res['condition']}, shading {res['shading']}.", method)
    elif key == "electrical":
        low = text.lower()
        phase = "three" if re.search(r"three|tri|3[- ]?ph", low) else ("single" if re.search(r"single|mono|1[- ]?ph", low) else None)
        amps = [float(x) for x in re.findall(r"(\d+)\s*a\b", low)] or [float(x) for x in re.findall(r"\b(\d{2,3})\b", low)]
        if phase is None:
            done = retry("Is your connection single-phase (monophasé) or three-phase (triphasé)?")
        elif not amps or not 10 <= amps[0] <= 100:
            done = retry("What is the rating of your main breaker in amperes (between 10 and 100)?")
        else:
            info["electrical"].update({"phase": phase, "main_breaker_a": amps[0]})
            done = ok(f"{phase.capitalize()}-phase connection, main breaker {amps[0]:.0f} A.")
    elif key == "location":
        if len(text.strip()) < 3:
            done = retry("Please tell us where the inverter can be installed.")
        else:
            info["preferences"].update({"system": "grid", "inverter_location": text.strip()[:120]})
            note = " Note: batteries and off-grid systems are not offered; we install grid-connected systems." if re.search(r"batter|hybrid|off.?grid|autonome|isolé", text.lower()) else ""
            done = ok("Inverter location noted." + note)

    r.info, r.checks = json.dumps(info), json.dumps(checks)
    if not done:
        return
    r.chat_step += 1
    if r.chat_step < len(STEPS):
        say(s, r, STEPS[r.chat_step][2])
        return
    say(s, r, "Thank you, everything is complete. We are now designing your solar system; you can follow the progress on this page.")
    event(s, r, "The assistant collected all the information.", "client")
    try:
        complete_info(s, r, info, "chatbot", extra_checks=[c for c in checks if c["method"] == "ai" and c["ok"]])
    except TransitionError as e:
        r.chat_step = 0
        say(s, r, "Some information is still missing: " + "; ".join(e.reasons) + ". Let's go through it again.")
        say(s, r, STEPS[0][2])
