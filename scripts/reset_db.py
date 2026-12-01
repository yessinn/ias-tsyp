"""Reset the database: drop, create, import the base seed, add the simulated history."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(ROOT / "scripts"))

from sqlmodel import Session  # noqa: E402

from app.db import engine, init_db  # noqa: E402
from app.seed import import_base, reset_db  # noqa: E402
import seed_history  # noqa: E402

if __name__ == "__main__":
    (ROOT / "data").mkdir(exist_ok=True)
    init_db()
    reset_db(engine)
    with Session(engine) as s:
        import_base(s)
        print("base seed imported")
        print("history:", seed_history.run(s))
