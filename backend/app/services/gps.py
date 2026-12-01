"""GPS simulator: a vehicle moves on a straight line from W1 to the site, at a speed you can
accelerate (admin page). Real phone GPS is used only with consent (crew app). Simulated."""
from datetime import datetime

from sqlmodel import Session, select

from .. import models as m
from ..engines.m3_dispatch import W1, road_km

speedup = {"factor": 30.0}  # 30x: a 45 min trip takes 90 s on screen


def positions(s: Session) -> list[dict]:
    out = []
    now = m.utcnow()
    q = select(m.Dispatch).where(m.Dispatch.status == "approved", m.Dispatch.departed_at.is_not(None))
    for d in s.exec(q).all():
        p = s.get(m.Project, d.project_id)
        v = s.get(m.Vehicle, d.vehicle_id)
        if d.arrived_at:
            frac, phase = 1.0, "on site"
        else:
            km = road_km(W1, (p.lat, p.lon))
            elapsed_h = (now - d.departed_at).total_seconds() / 3600 * speedup["factor"]
            frac = min(0.98, elapsed_h * 60 / max(km, 0.1))
            phase = "on the road"
        out.append({"vehicle_id": v.vehicle_id, "plate": v.plate_fake, "project_id": p.project_id, "phase": phase,
                    "lat": W1[0] + (p.lat - W1[0]) * frac, "lon": W1[1] + (p.lon - W1[1]) * frac,
                    "progress": round(frac, 3), "simulated": True})
    return out
