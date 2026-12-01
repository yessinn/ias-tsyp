"""Warehouse picking: light the slot, scan the QR, add to cart, approve (rules R01, R02, R03).

R01: a pick counts only if the scanned box QR matches the lit slot.
R02: stock changes only when the stock manager approves the cart.
R03: everything here is keyed by project ID; no client data is ever read.
"""
from sqlmodel import Session, select

from .. import models as m
from ..state_machine import TransitionError, compat, current_carts, log, transition
from . import hardware
from .bus import notify, publish

WH_ROLE = {"W1": "wh1", "W2": "wh2"}
WH_COLOR = {"W1": "blue", "W2": "orange"}


def cart_for(s: Session, cart_id: int, user: m.Employee) -> m.Cart:
    c = s.get(m.Cart, cart_id)
    if not c:
        raise TransitionError("Cart not found.", status=404)
    if WH_ROLE[c.warehouse] != user.app_role:
        raise TransitionError("This cart belongs to the other warehouse.", status=403)
    return c


def light(s: Session, cart: m.Cart, line_id: int) -> dict:
    ln = s.get(m.CartLine, line_id)
    if not ln or ln.cart_id != cart.id:
        raise TransitionError("Line not in this cart.", status=404)
    it = s.get(m.Item, ln.sku)
    req = hardware.led_set(cart.warehouse, it.led_index, WH_COLOR[cart.warehouse])
    return {"req_id": req, "slot": it.led_index, "shelf_slot": it.shelf_slot, "sku": it.sku}


def parse_qr(raw: str) -> str | None:
    """Product box QR format: SKU|{sku}"""
    parts = (raw or "").strip().split("|")
    return parts[1] if len(parts) == 2 and parts[0] == "SKU" else None


def scan_and_add(s: Session, cart: m.Cart, line_id: int, qr: str, qty: int, direction: str, user) -> dict:
    if cart.status != "open":
        raise TransitionError("Cart already approved.")
    ln = s.get(m.CartLine, line_id)
    if not ln or ln.cart_id != cart.id:
        raise TransitionError("Line not in this cart.", status=404)
    lit = hardware.shelf_state.get(cart.warehouse.lower(), {})
    expected = s.get(m.Item, ln.sku)
    if not lit or lit.get("slots") != [expected.led_index]:
        raise TransitionError("Tap the product first so the shelf lights its slot.")
    scanned = parse_qr(qr)
    if scanned != ln.sku:
        # R01: wrong box. Red on the shelf, nothing added, nothing changes in stock.
        hardware.led_set(cart.warehouse, expected.led_index, "red", "blink", 10)
        log(s, s.get(m.Project, cart.project_id), "scan_rejected", user.employee_id,
            f"Scanned {scanned or 'unreadable QR'} but slot {expected.shelf_slot} is {ln.sku}")
        s.commit()
        got = s.get(m.Item, scanned) if scanned else None
        raise TransitionError(
            f"Wrong item. You scanned {scanned or 'an unreadable code'}"
            + (f" ({got.name})" if got else "") + f", the lit slot {expected.shelf_slot} is {ln.sku} ({expected.name}). "
            "Put it back and take the box from the lit slot.", ["R01 QR does not match lit slot"])
    if qty < 1:
        raise TransitionError("Quantity must be at least 1.", status=422)
    if direction == "retrieve":
        if ln.qty_picked + qty > ln.qty_needed:
            raise TransitionError(f"Too many: cart needs {ln.qty_needed}, already {ln.qty_picked}.", status=422)
        ln.qty_picked += qty
    elif direction == "add":
        ln.qty_picked = max(0, ln.qty_picked - qty)  # put back on the shelf
    else:
        raise TransitionError("Choose add or retrieve.", status=422)
    ln.scan_ok = True
    hardware.led_set(cart.warehouse, expected.led_index, "green", "solid", 3)
    s.commit()
    return {"ok": True, "line_id": ln.id, "qty_picked": ln.qty_picked, "qty_needed": ln.qty_needed}


def approve(s: Session, cart: m.Cart, user: m.Employee) -> dict:
    """R02: stock moves only here. Then the card moves to 25% / 55%."""
    if cart.status != "open":
        raise TransitionError("Cart already approved.")
    lines = s.exec(select(m.CartLine).where(m.CartLine.cart_id == cart.id)).all()
    todo = [f"{ln.sku} {ln.qty_picked}/{ln.qty_needed}" for ln in lines if ln.qty_picked != ln.qty_needed or not ln.scan_ok]
    if todo:
        raise TransitionError("Pick and scan every line before approving: " + ", ".join(todo) + ".", todo)
    short = []
    for ln in lines:
        it = s.get(m.Item, ln.sku)
        if it.stock_qty < ln.qty_picked:
            short.append(f"{ln.sku}: stock {it.stock_qty}, cart needs {ln.qty_picked}")
    if short:
        raise TransitionError("Not enough stock. Tell purchasing. " + "; ".join(short) + ".", short)
    p = s.get(m.Project, cart.project_id)
    for ln in lines:
        it = s.get(m.Item, ln.sku)
        it.stock_qty -= ln.qty_picked
        s.add(m.StockMovement(sku=ln.sku, qty=-ln.qty_picked, reason="cart", ref=f"cart {cart.id} {p.project_id}"))
        if it.stock_qty < it.min_stock:
            notify(s, f"{it.sku} below minimum", f"Stock {it.stock_qty} {it.unit}, minimum {it.min_stock}",
                   to_role="purchasing", kind="risk")
    cart.status, cart.approved_by, cart.approved_at = "approved", user.employee_id, m.utcnow()
    if cart.created_at:
        from .. import constants
        from . import hr
        hr.record(s, user.employee_id, "cart_pick", p.project_id, cart.created_at, cart.approved_at,
                  margin_min=constants.get_all(s)["hr_pick_hours"] * 60)
    hardware.led_clear(cart.warehouse)
    s.flush()
    if p.state == "STOCK_REQUESTED":
        transition(s, p, "first_cart_approved", user, warehouse=cart.warehouse)
    if p.state == "PARTIAL_PICKED" and all(c.status == "approved" for c in current_carts(s, p)):
        transition(s, p, "carts_merged", user)
        if not p.ticket_id:
            r = compat(s, p)
            if not r.ok:
                notify(s, f"{p.project_id} kit check failed after merge", "; ".join(r.reasons), to_role="pm",
                       kind="blocked", project_id=p.project_id)
        notify(s, f"{p.project_id} ready for dispatch", f"Box colour {p.box_color}", to_role="pm",
               project_id=p.project_id)
    s.commit()
    publish("cart", {"cart_id": cart.id, "status": "approved"}, to_role=WH_ROLE[cart.warehouse])
    return {"ok": True, "project_state": p.state, "progress_pct": p.progress_pct, "box_color": p.box_color}
