"""Hardware layer. HARDWARE_MODE=fake (default): digital twins on screen via SSE.

The twins emit and accept EXACTLY the appendix-A MQTT payloads, so switching to real hardware only
replaces `_send` with an MQTT publish. Topics: gpc/{wh}/led/set, gpc/{wh}/led/clear,
gpc/gate/feedback, gpc/tower/set.
"""
import uuid
from datetime import datetime, timezone

from ..config import settings
from .bus import publish

# Current state of the twins (in memory; the real devices keep their own state)
shelf_state: dict[str, dict] = {"w1": {}, "w2": {}}
gate_sessions: dict[int, set[str]] = {}  # dispatch_id -> scanned refs
tower_state: dict = {"state": "off", "msg": ""}
log: list[dict] = []  # last messages, shown on the admin hardware panel


def _ts() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _send(topic: str, payload: dict):
    log.append({"topic": topic, "payload": payload, "ts": _ts()})
    del log[:-50]
    if settings.hardware_mode == "mqtt":  # appendix A, optional
        from . import mqtt_link
        mqtt_link.publish(topic, payload)
    publish("hardware", {"topic": topic, "payload": payload}, to_role="*")


def led_set(wh: str, slot: int, color: str, mode: str = "blink", ttl_s: int = 120) -> str:
    wh = wh.lower()
    req = uuid.uuid4().hex[:8]
    payload = {"req_id": req, "slots": [slot], "color": color, "mode": mode, "ttl_s": ttl_s}
    shelf_state[wh] = payload
    _send(f"gpc/{wh}/led/set", payload)
    return req


def led_clear(wh: str):
    wh = wh.lower()
    req = shelf_state.get(wh, {}).get("req_id", "")
    shelf_state[wh] = {}
    _send(f"gpc/{wh}/led/clear", {"req_id": req})


def gate_feedback(result: str, msg: str):
    _send("gpc/gate/feedback", {"result": result, "msg": msg, "ms": 2500 if result == "ok" else 4000})


def tower_set(state: str, msg: str):
    if tower_state.get("state") != state or tower_state.get("msg") != msg:
        tower_state.update(state=state, msg=msg)
        _send("gpc/tower/set", {"state": state, "msg": msg})
