"""Staff accounts: one email per person, the role is the last part of the address.

    first.last.<role>@gpc.com   e.g. ahmad.bensalah.pm@gpc.com

Passwords are random, kept in data/accounts.csv (git-ignored, readable only on this machine) so that a
database reset keeps the same passwords. The database stores only PBKDF2 hashes.
"""
import csv
import os
import secrets
import string
import unicodedata

from sqlmodel import Session, select

from . import models as m
from .config import settings
from .passwords import hash_password

ROLE_TAG = {"pm": "pm", "wh1": "wh1", "wh2": "wh2", "purchasing": "purchasing", "crew": "crew",
            "tech_eng": "tech", "tech_mgr": "techmgr", "commercial": "commercial", "hr": "hr",
            "admin": "admin", "finance": "finance"}
DOMAIN = "gpc.com"


def _slug(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return "".join(c for c in text if c.isalnum())


PARTICLES = {"ben", "bel", "bou", "el", "abdel", "ibn", "ben-", "bin"}


def make_email(name: str, app_role: str) -> str:
    """First name + family name. The family name starts at a particle (Ben Salah) or is the last word."""
    words = name.split()
    first, rest = words[0], words[1:] or ["staff"]
    start = next((i for i, w in enumerate(rest) if w.lower() in PARTICLES), len(rest) - 1)
    return f"{_slug(first)}.{_slug(''.join(rest[start:]))}.{ROLE_TAG.get(app_role, app_role)}@{DOMAIN}"


def unique_email(s: Session, name: str, app_role: str, employee_id: str | None = None) -> str:
    base, n = make_email(name, app_role), 2
    email = base
    while (o := s.exec(select(m.Employee).where(m.Employee.email == email)).first()) and o.employee_id != employee_id:
        email = base.replace("@", f"{n}@"); n += 1
    return email


def new_password() -> str:
    return _new_password()


def _new_password() -> str:
    """12 characters, letters and digits, easy to type (no 0/O, 1/l)."""
    alphabet = "".join(c for c in string.ascii_letters + string.digits if c not in "0O1lI")
    return "Gpc-" + "".join(secrets.choice(alphabet) for _ in range(8))


def _read() -> dict[str, str]:
    f = settings.accounts_file
    if not f.exists():
        return {}
    with open(f, encoding="utf-8") as fh:
        return {r["email"]: r["password"] for r in csv.DictReader(fh)}


def assign(s: Session) -> int:
    """Give every employee an email and a password hash; write data/accounts.csv."""
    dev = settings.dev_password or os.environ.get("GPC_DEV_PASSWORD", "")
    known = {} if dev else _read()
    rows, used = [], set()
    for e in s.exec(select(m.Employee).order_by(m.Employee.employee_id)).all():
        email, n = make_email(e.name, e.app_role), 2
        while email in used:  # two people with the same name and role
            email = make_email(e.name, e.app_role).replace("@", f"{n}@"); n += 1
        used.add(email)
        e.email = email
        pw = dev or known.get(e.email) or _new_password()
        e.password_hash = hash_password(pw)
        rows.append({"employee_id": e.employee_id, "name": e.name, "role": e.role, "email": e.email, "password": pw})
    s.flush()
    if not dev:
        settings.accounts_file.parent.mkdir(parents=True, exist_ok=True)
        with open(settings.accounts_file, "w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=["employee_id", "name", "role", "email", "password"], lineterminator="\n")
            w.writeheader()
            w.writerows(rows)
        try:
            os.chmod(settings.accounts_file, 0o600)
        except OSError:
            pass
    return len(rows)
