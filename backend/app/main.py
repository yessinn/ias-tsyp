"""FastAPI app: routers, error handling, CORS, background idle-alert loop."""
import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlmodel import Session

from .config import settings
from .db import engine, init_db
from .routers import admin, auth, crew, dispatch, finance, hr, projects, purchasing, requests, stream, users, warehouse
from .services import bus
from .state_machine import TransitionError, check_idle

log = logging.getLogger("gpc")


async def idle_loop():
    while True:
        await asyncio.sleep(20)
        try:
            with Session(engine) as s:
                await asyncio.to_thread(check_idle, s)
        except Exception as e:  # never kill the loop; no personal data in logs
            log.warning("idle check failed: %s", type(e).__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    bus.set_loop(asyncio.get_running_loop())
    task = asyncio.create_task(idle_loop())
    yield
    task.cancel()


app = FastAPI(title="GPCOps API", version="0.1.0", lifespan=lifespan,
              description="GPCOps: project-card ERP for solar installation operations.")
app.add_middleware(CORSMiddleware, allow_origins=[o.strip() for o in settings.cors_origins.split(",")],
                   allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"], allow_headers=["Authorization", "Content-Type"])


@app.exception_handler(TransitionError)
async def transition_error(_: Request, e: TransitionError):
    return JSONResponse({"detail": e.message, "reasons": e.reasons}, status_code=e.status)


for r in (auth, projects, dispatch, warehouse, crew, purchasing, admin, stream, requests, users, finance, hr):
    app.include_router(r.router)


@app.get("/api/health")
def health():
    return {"ok": True, "hardware_mode": settings.hardware_mode, "demo_mode": settings.demo_mode,
            "data": "simulated"}
