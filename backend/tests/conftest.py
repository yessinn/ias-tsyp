"""Test setup: a seeded template database is built once, then copied fresh for every test."""
import os
import shutil
import sys
import tempfile
from pathlib import Path

TMP = Path(tempfile.mkdtemp(prefix="gpc-test-"))
os.environ["DATABASE_URL"] = f"sqlite:///{TMP / 'test.db'}"
os.environ["PHOTO_DIR"] = str(TMP / "photos")
os.environ["DEMO_MODE"] = "true"
os.environ["DEV_PASSWORD"] = "gpc2026"  # tests: one known password, no accounts file
os.environ["ACCOUNTS_FILE"] = str(TMP / "accounts.csv")
os.environ["JWT_SECRET"] = "test-secret-0123456789-0123456789-abcdef"
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(ROOT / "scripts"))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlmodel import Session  # noqa: E402

from app import models as m  # noqa: E402
from app.db import engine, init_db  # noqa: E402
from app.seed import import_base, reset_db  # noqa: E402

TEMPLATE = TMP / "template.db"


def _build_template():
    import seed_history
    init_db()
    reset_db(engine)
    with Session(engine) as s:
        import_base(s)
        seed_history.run(s)
    engine.dispose()
    shutil.copy(TMP / "test.db", TEMPLATE)


_build_template()


@pytest.fixture(autouse=True)
def fresh_db():
    engine.dispose()
    for suffix in ("-wal", "-shm"):
        (TMP / f"test.db{suffix}").unlink(missing_ok=True)
    shutil.copy(TEMPLATE, TMP / "test.db")
    from app.routers import auth, crew, requests
    auth._hits.clear()
    requests._hits.clear()
    from app.services import hardware
    crew._gate.clear()
    hardware.shelf_state.update({"w1": {}, "w2": {}})
    yield


@pytest.fixture
def client():
    from app.main import app
    with TestClient(app) as c:
        yield c


@pytest.fixture
def session():
    with Session(engine) as s:
        yield s


def login(client, emp: str) -> dict:
    with Session(engine) as s:
        email = s.get(m.Employee, emp).email
    r = client.post("/api/auth/login", json={"email": email, "password": "gpc2026"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}
