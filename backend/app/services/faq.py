"""Assistant answers for clients: fixed, checked answers about the process (no invented facts).

Answers are in English like every message; the screen shows them in French or English (catalogue).
The intent comes from keywords (French, English, Arabic, Tunisian); the AI only picks an intent from this list
when no keyword matches a question. The project status answer reads the client's real status. "Talk to a
person" (or any question it cannot answer) is passed to the project manager.
"""
import re

from . import llm

INTENTS = {
    "person": r"conseiller|humain|une personne|parler (a|à|avec)|agent|human|real person|talk to (someone|a person)|call me|appel(ez|er)|"
              r"نحب نحكي|شخص|موظف|n7eb n7ki|nheb nahki",
    "status": r"o[uù] en est|statut|avancement|mon projet|ma demande|status|where is my|progress|وين وصل|win wsel|chnowa sar",
    "process": r"proc[ée]dure|[ée]tapes|comment (ça|ca) (marche|se d[ée]roule)|d[ée]roule|process|steps|how does it work|كيفاش|المراحل|kifech",
    "documents": r"documents?|papiers|pi[eè]ces|dossier|which papers|what do i need|وثائق|الأوراق|wra9|aw?ra9",
    "delay": r"combien de temps|d[ée]lai|quand (est-ce|commence|allez)|how long|when will|وقتاش|9addech mel wa9t|wa9tech",
    "warranty": r"garantie|warranty|ضمان|dhman",
    "subsidy": r"prosol|subvention|aide de l'[ée]tat|anme|subsid|منحة|دعم",
    "battery": r"batterie|battery|stockage|hybride|off.?grid|autonome|بطارية|batri",
    "payment": r"payer|paiement|acompte|r[ée]gler|payment|deposit|pay |خلاص|نخلص|nkhalas",
}
FR_HINT = re.compile(r"[àâçéèêëîïôûùüÿœ]|\b(je|vous|est|les|des|une|pour|mon|ma|quel|comment|quand|bonjour)\b|[؀-ۿ]", re.I)

ANSWERS = {
    "process": ("GPC's steps: 1) your request; 2) site study (an engineer visits within 100 km of Sfax, otherwise this assistant); 3) automatic sizing "
        "checked by our technical manager; 4) a quotation you accept and sign online; 5) the STEG/ANME file; 6) materials and installation; "
        "7) tests, STEG reception and meter; 8) follow-up and warranty."),
    "documents": ("Please have your STEG bills for the last 12 months, a copy of your national ID card (CIN), proof of ownership (or the landlord's "
        "authorisation) and, if you have it, your STEG subscription contract. The CIN is seen only by our technical manager."),
    "delay": ("It depends on the technical study, the STEG/ANME file, the availability of materials and our teams' schedule. We only give a date "
        "once these steps are done; you will see it here and can accept it or propose another one."),
    "warranty": ("After commissioning, your system is followed by our after-sales team for the warranty period in your contract. If anything goes "
        "wrong, write to us here."),
    "subsidy": ("With PROSOL Elec, the ANME subsidy is deducted from your quotation and a deposit is due at signature. You choose how to pay "
        "(cash, bank loan or PROSOL) when you accept the quotation."),
    "battery": ("GPC installs grid-connected systems only: no batteries, no hybrid or off-grid systems."),
    "payment": ("The amount, deposit and way to pay are on your quotation. A payment counts once our finance team validates it; the balance is "
        "paid before the project is closed."),
}
PERSON = "I have passed your message to our team: a GPC advisor will answer you here."


def intent(text: str) -> str | None:
    t = text.lower()
    for k, rx in INTENTS.items():
        if re.search(rx, t, re.I):
            return k
    if t.strip().endswith("?") and len(t) > 8:
        res = llm.ask_json("A solar installer's client wrote this message. Which topic is it about? Return {\"topic\": one of "
                           "\"process\", \"documents\", \"delay\", \"status\", \"warranty\", \"subsidy\", \"battery\", \"payment\", \"person\", \"other\"}",
                           text=text)
        k = (res or {}).get("topic")
        return k if k in INTENTS else None
    return None


def answer(text: str, status_label: str, progress: int, launch: str | None = None) -> tuple[str | None, bool]:
    """(reply, escalate). reply None: not a question for the assistant."""
    k = intent(text)
    if k is None:
        return None, False
    if k == "person":
        return PERSON, True
    if k == "status":
        return f"Your request is at: {status_label} ({progress}%)." + (f" Proposed installation date: {launch}." if launch else ""), False
    return ANSWERS[k], False
