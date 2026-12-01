"""Warehouse API (W1 blue, W2 orange). PRIVACY (R03): responses carry the project ID, box colour and
ticket only — never client name, town or location. A test asserts this."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session, select

from .. import models as m
from ..auth import require
from ..db import get_session
from ..seed import BOX_COLORS
from ..services import hardware
from ..services import stock as svc

router = APIRouter(prefix="/api/warehouse", tags=["warehouse"])
WH = Depends(require("wh1", "wh2"))
ROLE_WH = {"wh1": "W1", "wh2": "W2"}


def cart_view(s: Session, c: m.Cart) -> dict:
    p = s.get(m.Project, c.project_id)
    lines = []
    for ln in s.exec(select(m.CartLine).where(m.CartLine.cart_id == c.id).order_by(m.CartLine.id)).all():
        it = s.get(m.Item, ln.sku)
        lines.append({"id": ln.id, "sku": ln.sku, "name": it.name, "brand": it.brand, "shelf_slot": it.shelf_slot,
                      "led_index": it.led_index, "qty_needed": ln.qty_needed, "qty_picked": ln.qty_picked,
                      "scan_ok": ln.scan_ok, "unit": it.unit, "stock_qty": it.stock_qty})
    return {"cart_id": c.id, "project_id": c.project_id, "warehouse": c.warehouse, "status": c.status,
            "ticket_id": c.ticket_id, "box_color": p.box_color,
            "box_color_hex": BOX_COLORS.get(p.box_color) if p.box_color else None,
            "created_at": c.created_at, "approved_at": c.approved_at, "lines": lines}


@router.get("/queue")
def queue(user: m.Employee = WH, s: Session = Depends(get_session)):
    wh = ROLE_WH[user.app_role]
    open_ = s.exec(select(m.Cart).where(m.Cart.warehouse == wh, m.Cart.status == "open").order_by(m.Cart.id)).all()
    done = s.exec(select(m.Cart).where(m.Cart.warehouse == wh, m.Cart.status == "approved")
                  .order_by(m.Cart.approved_at.desc()).limit(10)).all()
    return {"warehouse": wh, "open": [cart_view(s, c) for c in open_], "recent": [cart_view(s, c) for c in done]}


@router.get("/carts/{cart_id}")
def get_cart(cart_id: int, user: m.Employee = WH, s: Session = Depends(get_session)):
    return cart_view(s, svc.cart_for(s, cart_id, user))


class LightIn(BaseModel):
    line_id: int


@router.post("/carts/{cart_id}/light")
def light(cart_id: int, body: LightIn, user: m.Employee = WH, s: Session = Depends(get_session)):
    return svc.light(s, svc.cart_for(s, cart_id, user), body.line_id)


class ScanIn(BaseModel):
    line_id: int
    qr: str = Field(max_length=120)
    qty: int = Field(ge=1, le=1000)
    direction: str = Field("retrieve", pattern="^(retrieve|add)$")


@router.post("/carts/{cart_id}/scan")
def scan(cart_id: int, body: ScanIn, user: m.Employee = WH, s: Session = Depends(get_session)):
    return svc.scan_and_add(s, svc.cart_for(s, cart_id, user), body.line_id, body.qr, body.qty, body.direction, user)


@router.post("/carts/{cart_id}/approve")
def approve(cart_id: int, user: m.Employee = WH, s: Session = Depends(get_session)):
    r = svc.approve(s, svc.cart_for(s, cart_id, user), user)
    return {"ok": r["ok"], "box_color": r["box_color"]}  # no project state details beyond colour


@router.get("/carts/{cart_id}/label")
def label(cart_id: int, user: m.Employee = WH, s: Session = Depends(get_session)):
    """Printable box label: project ID, warehouse, colour, QR payload GPC|{project_id}|{wh}|{color}."""
    c = svc.cart_for(s, cart_id, user)
    v = cart_view(s, c)
    color = v["box_color"] or "pending"
    return {**v, "qr_payload": f"GPC|{c.project_id}|{c.warehouse}|{color}"}


@router.get("/shelf")
def shelf(user: m.Employee = WH, s: Session = Depends(get_session)):
    wh = ROLE_WH[user.app_role]
    w = s.get(m.Warehouse, wh)
    items = s.exec(select(m.Item).where(m.Item.warehouse == wh).order_by(m.Item.led_index)).all()
    return {"warehouse": wh, "led_slots": w.led_slots, "state": hardware.shelf_state.get(wh.lower(), {}),
            "slots": [{"led_index": i.led_index, "sku": i.sku, "shelf_slot": i.shelf_slot, "name": i.name,
                       "stock_qty": i.stock_qty, "min_stock": i.min_stock, "unit": i.unit} for i in items]}


@router.get("/items")
def items(user: m.Employee = WH, s: Session = Depends(get_session)):
    wh = ROLE_WH[user.app_role]
    return [i.model_dump() for i in s.exec(select(m.Item).where(m.Item.warehouse == wh).order_by(m.Item.led_index)).all()]


class CountIn(BaseModel):
    kind: str = Field(pattern="^(full|rotating)$")
    counts: dict[str, int]


@router.post("/counts")
def submit_count(body: CountIn, user: m.Employee = WH, s: Session = Depends(get_session)):
    """Cycle count: records variance; stock is corrected to the counted value (a 'count' movement)."""
    wh = ROLE_WH[user.app_role]
    out = []
    for sku, counted in body.counts.items():
        it = s.get(m.Item, sku)
        if not it or it.warehouse != wh or counted < 0:
            raise HTTPException(422, f"{sku} is not an item of {wh} or the count is negative.")
        s.add(m.InventoryCount(kind=body.kind, warehouse=wh, sku=sku, expected_qty=it.stock_qty,
                               counted_qty=counted, counted_by=user.employee_id, is_simulated=False))
        if counted != it.stock_qty:
            s.add(m.StockMovement(sku=sku, qty=counted - it.stock_qty, reason="count", ref=body.kind))
        out.append({"sku": sku, "expected": it.stock_qty, "counted": counted, "variance": counted - it.stock_qty})
        it.stock_qty = counted
    s.commit()
    return out


@router.get("/qr-codes")
def qr_codes(user: m.Employee = WH, s: Session = Depends(get_session)):
    """Payloads of the product box QR codes (for printing or the 'simulate scan' buttons)."""
    wh = ROLE_WH[user.app_role]
    return [{"sku": i.sku, "qr": f"SKU|{i.sku}", "name": i.name}
            for i in s.exec(select(m.Item).where(m.Item.warehouse == wh)).all()]
