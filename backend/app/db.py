"""Database engine and session. SQLite in WAL mode so the API and SSE can read while writing."""
from sqlalchemy import event
from sqlmodel import Session, SQLModel, create_engine

from .config import settings

engine = create_engine(settings.database_url, connect_args={"check_same_thread": False})


@event.listens_for(engine, "connect")
def _sqlite_pragmas(dbapi_conn, _):
    cur = dbapi_conn.cursor()
    cur.execute("PRAGMA journal_mode=WAL")
    cur.execute("PRAGMA foreign_keys=ON")
    cur.close()


def init_db(eng=engine):
    from . import models  # noqa: F401  (register tables)
    SQLModel.metadata.create_all(eng)


def get_session():
    with Session(engine) as s:
        yield s
