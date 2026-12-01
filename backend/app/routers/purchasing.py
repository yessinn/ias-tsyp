"""Purchasing API: stock runway + forecast (M4), reorder proposal, analytics (M5), inventory, orders."""
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from .. import constants
from .. import models as m
from ..auth import require
from ..db import get_session
from ..engines.m4_forecast import forecast_sku
from ..engines.m5_analytics import most_consumed, supplier_ranking

router = APIRouter(prefix="/api/purchasing", tags=["purchasing"])
BUY = Depends(require("purchasing", "pm"))
PIPELINE = ("NEW", "DATE_PROPOSED", "ACCEPTED", "STOCK_REQUESTED")
HISTORY_DAYS = 90


def daily_series(s: Session, sku: str, today: date) -> list[float]:
    start = today - timedelta(days=HISTORY_DAYS)
    series = [0.0] * HISTORY_DAYS
    for mv in s.exec(select(m.StockMovement).where(m.StockMovement.sku == sku, m.StockMovement.qty < 0,
                                                   m.StockMovement.reason.in_(("cart", "after-sales")),
                                                   m.StockMovement.ts >= datetime(start.year, start.month, start.day))):
        i = (mv.ts.date() - start).days
        if 0 <= i < HISTORY_DAYS:
            series[i] += -mv.qty
    return series


def committed(s: Session, today: date) -> dict[str, list[tuple[date, int, str]]]:
    """Kit lines of projects not yet picked, dated by launch date (or requested date)."""
    out: dict[str, list] = {}
    for p in s.exec(select(m.Project).where(m.Project.state.in_(PIPELINE))).all():
        d = p.launch_date or p.requested_date or today
        for ln in s.exec(select(m.ProjectLine).where(m.ProjectLine.project_id == p.project_id)).all():
            out.setdefault(ln.sku, []).append((max(d, today), ln.qty, p.project_id))
    return out


def forecasts(s: Session):
    today = m.today()
    c = constants.get_all(s)
    com = committed(s, today)
    pos = s.exec(select(m.PurchaseOrder).where(m.PurchaseOrder.status == "open")).all()
    out = []
    for it in s.exec(select(m.Item).order_by(m.Item.warehouse, m.Item.led_index)).all():
        f = forecast_sku(it.sku, it.stock_qty, it.lead_time_days, daily_series(s, it.sku, today), com.get(it.sku, []),
                         [(po.expected_on, po.qty) for po in pos if po.sku == it.sku], c, today)
        out.append({**f.__dict__, "name": it.name, "unit": it.unit, "warehouse": it.warehouse,
                    "min_stock": it.min_stock, "supplier_id": it.supplier_id, "lead_time_days": it.lead_time_days,
                    "unit_cost_tnd": it.unit_cost_tnd, "order_value_tnd": round(f.reorder_qty * it.unit_cost_tnd)})
    return out


@router.get("/forecast", dependencies=[BUY])
def forecast(s: Session = Depends(get_session)):
    rows = forecasts(s)
    order = {"blocked": 0, "risk": 1, "ok": 2}
    return sorted(rows, key=lambda r: (order[r["risk"]], r["days_cover"] if r["days_cover"] is not None else 9999))


@router.get("/analytics", dependencies=[BUY])
def analytics(s: Session = Depends(get_session)):
    items = {i.sku: i for i in s.exec(select(m.Item)).all()}
    since = m.utcnow() - timedelta(days=HISTORY_DAYS)
    mv = s.exec(select(m.StockMovement).where(m.StockMovement.ts >= since)).all()
    return {"most_consumed": most_consumed(mv, items),
            "suppliers": [x.__dict__ for x in supplier_ranking(s.exec(select(m.Supplier)).all(),
                                                                s.exec(select(m.PurchaseOrder)).all())]}


@router.get("/orders", dependencies=[BUY])
def orders(s: Session = Depends(get_session)):
    return [o.model_dump() for o in s.exec(select(m.PurchaseOrder).order_by(m.PurchaseOrder.ordered_on.desc())).all()]


class OrderIn(BaseModel):
    sku: str
    qty: int = Field(ge=1, le=10000)


@router.post("/orders")
def place_order(body: OrderIn, user: m.Employee = Depends(require("purchasing")), s: Session = Depends(get_session)):
    it = s.get(m.Item, body.sku)
    if not it:
        raise HTTPException(404, "Unknown SKU.")
    today = m.today()
    po = m.PurchaseOrder(supplier_id=it.supplier_id, sku=it.sku, qty=body.qty, ordered_on=today,
                         expected_on=today + timedelta(days=it.lead_time_days), is_simulated=False)
    s.add(po)
    s.add(m.Event(type="purchase_order", user_id=user.employee_id, detail=f"{it.sku} x{body.qty} from {it.supplier_id}"))
    s.commit()
    return po.model_dump()


@router.post("/orders/{po_id}/receive")
def receive(po_id: int, user: m.Employee = Depends(require("purchasing")), s: Session = Depends(get_session)):
    po = s.get(m.PurchaseOrder, po_id)
    if not po or po.status != "open":
        raise HTTPException(404, "Open order not found.")
    po.status, po.received_on = "received", m.today()
    it = s.get(m.Item, po.sku)
    it.stock_qty += po.qty
    s.add(m.StockMovement(sku=po.sku, qty=po.qty, reason="purchase", ref=f"PO {po.id}"))
    s.commit()
    return po.model_dump()


@router.get("/inventory", dependencies=[BUY])
def inventory(s: Session = Depends(get_session)):
    rows = s.exec(select(m.InventoryCount).order_by(m.InventoryCount.ts.desc())).all()
    items = {i.sku: i for i in s.exec(select(m.Item)).all()}
    return [{**r.model_dump(), "variance": r.counted_qty - r.expected_qty,
             "variance_tnd": round((r.counted_qty - r.expected_qty) * items[r.sku].unit_cost_tnd)} for r in rows]
