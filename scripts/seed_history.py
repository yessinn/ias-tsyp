"""Extend the base seed with one year of believable, SIMULATED history (fixed seed -> same output).

Adds: ~114 completed projects (Jan-Nov 2026, summer peak) + 6 in progress (one per mid-flow state),
moves the 20 upcoming projects to NEW / DATE_PROPOSED, 90 days of stock movements, ~25 purchase
orders (some late), trips with punctuality, ~12 incidents, inventory counts, placeholder photos,
~40 prospect leads, RFID tags. Everything is flagged is_simulated.

Run: python scripts/seed_history.py   (called by `make demo` after the base import)
"""
import json
import math
import random
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from PIL import Image, ImageDraw  # noqa: E402
from sqlmodel import Session, select  # noqa: E402

from app import models as m  # noqa: E402
from app.config import settings  # noqa: E402
from app.seed import BOX_COLORS, PROGRESS  # noqa: E402

SEED = 2026
TODAY = date.today()  # in-progress cards are placed around the day you run the demo
NOW = datetime.now().replace(second=0, microsecond=0)
W1 = (34.7569, 10.7150)

# Approximate coordinates of Sfax districts and nearby towns, with weights.
PLACES = {
    "Sfax ville": ((34.7406, 10.7603), 18), "Sakiet Ezzit": ((34.8000, 10.7600), 10),
    "Sakiet Eddaier": ((34.7950, 10.8000), 9), "Gremda": ((34.7900, 10.7200), 8),
    "El Ain": ((34.7650, 10.7250), 8), "Chihia": ((34.8050, 10.6900), 6), "Thyna": ((34.6800, 10.7000), 7),
    "Agareb": ((34.7333, 10.5333), 5), "Jebeniana": ((35.0333, 10.9167), 5), "Mahres": ((34.5222, 10.4958), 5),
    "Skhira": ((34.3006, 10.0719), 3), "Kerkennah": ((34.7167, 11.1833), 4),
}
FIRST = ["Mohamed", "Ahmed", "Ali", "Slim", "Anis", "Bilel", "Chokri", "Fathi", "Hatem", "Jalel", "Lotfi",
         "Mehdi", "Nabil", "Raouf", "Sami", "Tarek", "Wassim", "Zied", "Amel", "Basma", "Dorra", "Emna",
         "Ghada", "Hana", "Ines", "Khawla", "Lamia", "Mouna", "Olfa", "Sabrine", "Yosra", "Rania", "Houssem"]
LAST = ["Ben Ammar", "Ben Youssef", "Bouzid", "Chebbi", "Dhouib", "Ferchichi", "Gargouri", "Hamdi", "Jlassi",
        "Kallel", "Landolsi", "Mkaouar", "Naceur", "Omrani", "Rekik", "Saidi", "Triki", "Zribi", "Abid",
        "Ellouze", "Fourati", "Haddar", "Khemakhem", "Makni", "Sallemi", "Turki", "Frikha", "Charfi"]
# Completed installs per month Jan..Nov (summer peak), total 114 (+6 in progress = 120)
PER_MONTH = [6, 7, 9, 10, 11, 13, 14, 13, 11, 10, 10]
CREW = ["E07", "E08", "E09", "E10", "E11", "E12", "E13", "E14", "E15"]
DRIVERS = ["E07", "E09", "E12", "E15"]
ELECTRICIANS = ["E08", "E13"]

rng = random.Random(SEED)


def hav(a, b):
    r = 6371.0
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dp, dl = p2 - p1, math.radians(b[1] - a[1])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def at(day: date, hour: float) -> datetime:
    return datetime(day.year, day.month, day.day) + timedelta(hours=hour)


def weekday_in_month(month: int) -> date:
    while True:
        dd = date(2026, month, rng.randint(1, 28))
        if dd.weekday() < 5 and dd < TODAY:
            return dd


def placeholder(path: Path, title: str, sub: str, tone: tuple[int, int, int]):
    """Simple generated image (no stock photos): a roof outline with a label."""
    img = Image.new("RGB", (480, 320), (246, 244, 239))
    dr = ImageDraw.Draw(img)
    dr.rectangle([0, 0, 479, 319], outline=(228, 224, 214), width=2)
    dr.polygon([(90, 210), (240, 110), (390, 210)], outline=(27, 31, 35), width=3)
    dr.rectangle([110, 210, 370, 270], outline=(27, 31, 35), width=3)
    if "After" in title:
        for i in range(4):
            x = 150 + i * 45
            dr.polygon([(x, 185), (x + 38, 160), (x + 38, 175), (x, 200)], fill=tone)
    dr.text((16, 14), title, fill=(27, 31, 35))
    dr.text((16, 32), sub, fill=(91, 97, 104))
    img.save(path, optimize=True)


class Builder:
    def __init__(self, s: Session):
        self.s = s
        self.items = {i.sku: i for i in s.exec(select(m.Item)).all()}
        self.bom = {}
        for b in s.exec(select(m.BomTemplateLine)).all():
            self.bom.setdefault(b.template_id, []).append((b.sku, b.qty))
        self.weight = {t: round(sum(self.items[k].weight_kg * q for k, q in lst), 1) for t, lst in self.bom.items()}
        self.used_names = {c.client_name for c in s.exec(select(m.Client)).all()}
        self.client_n = len(self.used_names)
        self.project_n = 20
        self.trip_n = 0
        self.photo_dir = settings.photo_dir
        self.photo_dir.mkdir(parents=True, exist_ok=True)
        self.consumption: dict[date, dict[str, int]] = {}
        self.driver_last: dict[str, date] = {}
        self.busy: dict[date, set] = {}
        self.off = [(u.employee_id, u.date_from, u.date_to) for u in s.exec(select(m.EmployeeUnavailability)).all()] + \
                   [(u.vehicle_id, u.date_from, u.date_to) for u in s.exec(select(m.VehicleUnavailability)).all()]

    # ---------- helpers
    def new_client(self):
        while True:
            nm = f"{rng.choice(FIRST)} {rng.choice(LAST)}"
            if nm not in self.used_names:
                self.used_names.add(nm)
                break
        town = rng.choices(list(PLACES), weights=[w for _, w in PLACES.values()])[0]
        (la, lo), _ = PLACES[town]
        lat, lon = round(la + rng.uniform(-0.02, 0.02), 5), round(lo + rng.uniform(-0.02, 0.02), 5)
        self.client_n += 1
        c = m.Client(client_id=f"C{self.client_n:04d}", client_name=nm, town=town, lat=lat, lon=lon,
                     payment_pct=rng.choice([50, 100]))
        self.s.add(c)
        self.s.flush()
        return c

    def new_project(self, c: m.Client, state: str, req: date):
        self.project_n += 1
        tpl = "T5.5" if rng.random() < 0.3 else "T3.6"
        kwp = 5.5 if tpl == "T5.5" else 3.6
        p = m.Project(
            project_id=f"A{self.project_n:05d}", client_id=c.client_id, town=c.town, lat=c.lat, lon=c.lon,
            template_id=tpl, kwp=kwp, requested_date=req, launch_date=req, payment_pct=c.payment_pct,
            steg_status="approved", est_road_km_from_W1=round(hav(W1, (c.lat, c.lon)) * 1.3, 1),
            est_load_weight_kg=self.weight[tpl], install_hours=rng.choice([6, 7, 8]),
            contract_value_tnd=int(kwp * rng.randint(2400, 3000)), state=state, progress_pct=PROGRESS[state])
        self.s.add(p)
        self.s.flush()
        for sku, q in self.bom[tpl]:
            self.s.add(m.ProjectLine(project_id=p.project_id, sku=sku, qty=q))
        return p

    def ev(self, p, typ, user, ts, frm=None, to=None, detail=""):
        ts = min(ts, NOW - timedelta(minutes=5))  # history never lies in the future
        self.s.add(m.Event(project_id=p.project_id, type=typ, user_id=user, ts=ts, from_state=frm, to_state=to,
                           detail=detail))

    def carts(self, p, created: datetime, approved: dict[str, datetime | None]):
        for wh in ("W1", "W2"):
            ap = approved.get(wh)
            c = m.Cart(project_id=p.project_id, warehouse=wh, status="approved" if ap else "open",
                       created_at=created, approved_at=ap, approved_by=("E02" if wh == "W1" else "E03") if ap else None)
            self.s.add(c)
            self.s.flush()
            for sku, q in self.bom[p.template_id]:
                if self.items[sku].warehouse == wh:
                    self.s.add(m.CartLine(cart_id=c.id, sku=sku, qty_needed=q, qty_picked=q if ap else 0,
                                          scan_ok=bool(ap)))
                    if ap:
                        day = ap.date()
                        self.consumption.setdefault(day, {}).setdefault(sku, 0)
                        self.consumption[day][sku] += q

    def pick_crew(self, day: date):
        # Respect the 24 h rest and never book one person twice on the same day.
        busy = self.busy.setdefault(day, set())
        busy |= {k for k, a, b in self.off if a <= day <= b}  # sick, leave, service: never booked
        drivers = [e for e in DRIVERS if self.driver_last.get(e) != day - timedelta(days=1) and e not in busy] or \
            [e for e in DRIVERS if e not in busy] or DRIVERS
        drv = rng.choice(drivers)
        self.driver_last[drv] = day
        elec = rng.choice([e for e in ELECTRICIANS if e not in busy] or ELECTRICIANS)
        third = rng.choice([e for e in CREW if e not in (drv, elec) and e not in busy] or [e for e in CREW if e not in (drv, elec)])
        busy.update((drv, elec, third))
        return drv, [elec, third]

    def veh_note(self, p) -> str:
        return f"Load {p.est_load_weight_kg:.0f} kg within payload; {p.est_road_km_from_W1:.0f} km from W1 (R06)."

    def vehicle_for(self, weight: float, day: date) -> str:
        used = self.busy.setdefault(day, set())
        used |= {k for k, a, b in self.off if a <= day <= b}
        opts = [v for v in (["V01", "V02", "V04"] if weight > 650 else ["V01", "V02", "V03"]) if v not in used] or ["V04"]
        v = rng.choice(opts)
        used.add(v)
        return v

    def dispatch(self, p, day: date, status: str, done_upto: str | None, late: bool = False):
        """Create a dispatch (trip). done_upto: None, 'departed', 'arrived', 'installed', 'returned'."""
        self.trip_n += 1
        drv, others = self.pick_crew(day)
        km = p.est_road_km_from_W1
        travel_h = km / 60 + (1.25 if p.town == "Kerkennah" else 0)
        dep = at(day, 8)
        arr_plan = dep + timedelta(hours=travel_h)
        delay = timedelta(minutes=rng.randint(25, 90)) if late else timedelta(minutes=rng.randint(-10, 10))
        dsp = m.Dispatch(project_id=p.project_id, trip_id=f"T{self.trip_n:04d}", date=day,
                         vehicle_id=self.vehicle_for(p.est_load_weight_kg, day), status=status, km=round(2 * km, 1),
                         cost_tnd=round(2 * km * 0.095 * 2.525 + 3 * (2 * travel_h + p.install_hours) * 12, 1),
                         planned_departure=dep, planned_arrival=arr_plan, reason=f"{self.veh_note(p)} Crew of 3 with an electrician; driver rested over 24 h (R07, R08).",
                         planned_return=dep + timedelta(hours=2 * travel_h + p.install_hours),
                         is_simulated=True)
        steps = ["departed", "arrived", "installed", "returned"]
        n = steps.index(done_upto) + 1 if done_upto else 0
        if n >= 1:
            dsp.departed_at = dep + delay / 2
        if n >= 2:
            dsp.arrived_at = arr_plan + delay
            dsp.arrived_lat, dsp.arrived_lon = p.lat + rng.uniform(-.0003, .0003), p.lon + rng.uniform(-.0003, .0003)
            dsp.install_started_at = dsp.arrived_at + timedelta(minutes=10)
        if n >= 3:
            dsp.install_finished_at = dsp.install_started_at + timedelta(hours=p.install_hours + rng.uniform(-1, 1.5))
        if n >= 4:
            dsp.returned_at = dsp.install_finished_at + timedelta(hours=travel_h)
        for f in ("departed_at", "arrived_at", "install_started_at", "install_finished_at", "returned_at"):
            if getattr(dsp, f) and getattr(dsp, f) > NOW:  # demo run before 08:00: keep times in the past
                setattr(dsp, f, NOW - timedelta(minutes={"departed_at": 50, "arrived_at": 20}.get(f, 10)))
        self.s.add(dsp)
        self.s.flush()
        self.s.add(m.DispatchCrew(dispatch_id=dsp.id, employee_id=drv, is_driver=True))
        for e in others:
            self.s.add(m.DispatchCrew(dispatch_id=dsp.id, employee_id=e))
        return dsp

    def photos(self, p, dsp, kinds):
        for k in kinds:
            fn = f"seed_{p.project_id}_{k}.png"
            title = "Before" if k == "before" else "After"
            placeholder(self.photo_dir / fn, f"{title} - {p.project_id}", f"{p.town}",
                        (15, 110, 86))
            ts = dsp.install_started_at if k == "before" else dsp.install_finished_at
            self.s.add(m.Photo(project_id=p.project_id, kind=k, file_name=fn, taken_by="E08", ts=ts,
                               lat=dsp.arrived_lat, lon=dsp.arrived_lon, is_simulated=True))

    # ---------- the flows
    def full_timeline(self, p, day: date, upto: str, late=False):
        """Write events, carts and dispatch for a project that reached `upto`."""
        order = list(PROGRESS)
        stop = order.index(upto)
        created = at(day - timedelta(days=rng.randint(18, 30)), 9 + rng.random() * 6)
        t = created
        self.ev(p, "created", "E01", t, None, "NEW", "Project created from template " + p.template_id)
        p.created_at = created
        t += timedelta(hours=rng.randint(2, 30))
        self.ev(p, "transition", "E01", t, "NEW", "DATE_PROPOSED", f"Launch date proposed: {day:%a %d %b}")
        t += timedelta(hours=rng.randint(4, 48))
        self.ev(p, "transition", "E01", t, "DATE_PROPOSED", "ACCEPTED", "M1 compatibility passed")
        if stop < order.index("STOCK_REQUESTED"):
            return None
        t_req = at(day - timedelta(days=rng.randint(2, 4)), 9)
        self.ev(p, "transition", "E01", t_req, "ACCEPTED", "STOCK_REQUESTED", "Two carts created (W1, W2)")
        ap1 = t_req + timedelta(hours=rng.uniform(1, 5))
        ap2 = ap1 + timedelta(hours=rng.uniform(0.5, 6))
        approved = {}
        if stop >= order.index("PARTIAL_PICKED"):
            approved["W1"] = ap1
            self.ev(p, "cart_approved", "E02", ap1, "STOCK_REQUESTED", "PARTIAL_PICKED", "W1 cart approved")
        if stop >= order.index("MERGED"):
            approved["W2"] = ap2
            self.ev(p, "cart_approved", "E03", ap2, "PARTIAL_PICKED", "MERGED", f"Carts merged, box colour {p.box_color}")
        self.carts(p, t_req, approved)
        if stop < order.index("DISPATCH_APPROVED"):
            return None
        status = "done" if stop >= order.index("DONE") else "approved"
        prog = {"DISPATCH_APPROVED": None, "LOADED": "departed", "ON_SITE": "arrived"}.get(upto, "returned")
        dsp = self.dispatch(p, day, status, prog, late)
        self.ev(p, "transition", "E01", at(day - timedelta(days=1), 15), "MERGED", "DISPATCH_APPROVED",
                f"Vehicle {dsp.vehicle_id}, trip {dsp.trip_id}")
        if dsp.departed_at:
            self.ev(p, "transition", "E07", dsp.departed_at, "DISPATCH_APPROVED", "LOADED", "Departure check passed")
        if dsp.arrived_at:
            self.ev(p, "transition", "E08", dsp.arrived_at, "LOADED", "ON_SITE", "Arrival with GPS")
            self.photos(p, dsp, ["before"])
        if dsp.install_finished_at:
            self.photos(p, dsp, ["after"])
            self.ev(p, "transition", "E08", dsp.returned_at, "ON_SITE", "INSTALLED", "After photo, back at warehouse")
            done_t = dsp.returned_at + timedelta(days=rng.randint(1, 4))
            self.ev(p, "transition", "E01", done_t, "INSTALLED", "DONE", "Final check passed, remaining payment recorded")
            p.remaining_paid = True
            p.warranty_end = date(day.year + 2, day.month, min(day.day, 28))
            self.ev(p, "transition", "E01", done_t + timedelta(minutes=5), "DONE", "AFTER_SALES", "Warranty 24 months")
            if upto == "ARCHIVED":
                self.ev(p, "transition", "E01", done_t + timedelta(days=30), "AFTER_SALES", "ARCHIVED",
                        "After-sales follow-up closed (warranty still running)")
        p.state_since = t
        return dsp

    def completed(self):
        colors = list(BOX_COLORS)
        all_done = []
        for mi, n in enumerate(PER_MONTH):
            for _ in range(n):
                day = weekday_in_month(mi + 1)
                c = self.new_client()
                p = self.new_project(c, "ARCHIVED", day)
                p.box_color = rng.choice(colors)
                all_done.append((day, p))
        all_done.sort(key=lambda x: x[0])
        # The ~15 most recent installs stay in after-sales follow-up; older ones are archived.
        for i, (day, p) in enumerate(all_done):
            state = "AFTER_SALES" if i >= len(all_done) - 15 else "ARCHIVED"
            p.state = state
            self.full_timeline(p, day, state, late=rng.random() < 0.15)
        return [p for _, p in all_done]

    def in_progress(self):
        states = ["STOCK_REQUESTED", "PARTIAL_PICKED", "MERGED", "DISPATCH_APPROVED", "LOADED", "ON_SITE"]
        colors = iter(["teal", "plum", "olive", "ochre"])
        out = []
        for i, st in enumerate(states):
            day = TODAY + timedelta(days=1 + i // 2)
            if st in ("LOADED", "ON_SITE"):
                day = TODAY  # trips happening on the demo day
            c = self.new_client()
            p = self.new_project(c, st, day)
            if PROGRESS[st] >= PROGRESS["MERGED"]:
                p.box_color = next(colors)
            self.full_timeline(p, day, st)
            out.append(p)
        return out

    def upcoming(self):
        """The 20 base projects: half NEW, half DATE_PROPOSED with a launch date."""
        for p in self.s.exec(select(m.Project).where(m.Project.project_id <= "A00020")).all():
            t = at(TODAY - timedelta(days=rng.randint(1, 10)), 10)
            p.created_at = t
            self.ev(p, "created", "E05", t, None, "NEW", "Project created from template " + p.template_id)
            if int(p.project_id[1:]) % 2 == 0:
                p.state, p.progress_pct, p.launch_date = "DATE_PROPOSED", PROGRESS["DATE_PROPOSED"], p.requested_date
                t2 = t + timedelta(hours=rng.randint(2, 20))
                self.ev(p, "transition", "E01", t2, "NEW", "DATE_PROPOSED", f"Launch date proposed: {p.requested_date}")
                p.state_since = t2
            else:
                p.state_since = t

    def stock_movements(self):
        """90 days of movements: project picks (from carts) + background small issues + receipts."""
        start = TODAY - timedelta(days=90)
        for day, per_sku in self.consumption.items():
            if day < start:
                continue
            for sku, q in per_sku.items():
                self.s.add(m.StockMovement(sku=sku, qty=-q, reason="cart", ref="seed", is_simulated=True,
                                           ts=at(day, 10 + rng.random() * 6)))
        d0 = start
        while d0 < TODAY:
            if d0.weekday() < 6:
                for sku in ("CAB-MC4-M", "CAB-MC4-F", "TIE-CAB", "CLAMP-AL", "CAB-EARTH-6"):
                    if rng.random() < (0.5 if d0.weekday() in (0, 3) else 0.25):  # weekly pattern
                        q = rng.randint(1, 4)
                        if rng.random() < 0.03:
                            q *= 6  # occasional spike (after-sales repair batch)
                        self.s.add(m.StockMovement(sku=sku, qty=-q, reason="after-sales", ref="seed",
                                                   is_simulated=True, ts=at(d0, 11)))
            d0 += timedelta(days=1)

    def purchase_orders(self):
        sups = {sp.supplier_id: sp for sp in self.s.exec(select(m.Supplier)).all()}
        late_bias = {"S01": 0.35, "S02": 0.08, "S03": 0.2, "S04": 0.4, "S05": 0.05}
        skus = list(self.items)
        for _ in range(25):
            sku = rng.choice(skus)
            it = self.items[sku]
            sp = sups[it.supplier_id]
            od = TODAY - timedelta(days=rng.randint(10, 300))
            exp = od + timedelta(days=sp.lead_time_days)
            late = rng.random() < late_bias[sp.supplier_id]
            rec = exp + timedelta(days=rng.randint(2, 6) if late else rng.randint(-1, 0))
            qty = max(it.min_stock, 10) * rng.choice([1, 2])
            po = m.PurchaseOrder(supplier_id=sp.supplier_id, sku=sku, qty=qty, ordered_on=od, expected_on=exp,
                                 received_on=rec, status="received")
            self.s.add(po)
            if rec >= TODAY - timedelta(days=90):
                self.s.add(m.StockMovement(sku=sku, qty=qty, reason="purchase", ref="PO seed", is_simulated=True,
                                           ts=at(rec, 9)))
        # one open order still on the way
        self.s.add(m.PurchaseOrder(supplier_id="S01", sku="PV-450", qty=60, ordered_on=TODAY - timedelta(days=3),
                                   expected_on=TODAY + timedelta(days=4), status="open"))

    def incidents(self, done):
        types = [("missing part on site", 600, "Cable ties missing; partial return trip"),
                 ("wrong breaker", 420, "AC 32 A breaker picked instead of AC 20 A; swapped next day"),
                 ("late arrival", 150, "Traffic at the Sfax port road; crew arrived 70 min late"),
                 ("damaged panel", 400, "One panel cracked during loading; replaced from stock"),
                 ("vehicle breakdown", 650, "Flat tyre on the GP1; crew idle two hours")]
        picks = rng.sample(done, 12)
        for i, p in enumerate(picks, start=1):
            typ, cost, desc = types[i % len(types)]
            self.s.add(m.Incident(incident_id=f"H{i:02d}", project_id=p.project_id, date=p.launch_date, type=typ,
                                  baseline_cost_tnd_fake=cost + rng.randint(-50, 80), description=desc,
                                  status="closed", raised_by="E08"))

    def counts(self):
        for sku, it in self.items.items():
            exp = it.stock_qty + rng.randint(0, 15)
            self.s.add(m.InventoryCount(kind="full", warehouse=it.warehouse, sku=sku, expected_qty=exp,
                                        counted_qty=exp + rng.choice([0, 0, 0, -1, 1, -2]),
                                        counted_by="E02" if it.warehouse == "W1" else "E03",
                                        ts=datetime(2026, 1, 9, 16)))
        for when in (datetime(2026, 6, 12, 15), datetime(2026, 10, 16, 15)):
            for sku in rng.sample(list(self.items), 5):
                it = self.items[sku]
                exp = it.stock_qty + rng.randint(0, 10)
                self.s.add(m.InventoryCount(kind="rotating", warehouse=it.warehouse, sku=sku, expected_qty=exp,
                                            counted_qty=exp + rng.choice([0, 0, -1, 1]),
                                            counted_by="E02" if it.warehouse == "W1" else "E03", ts=when))

    def leads(self, done):
        for p in rng.sample(done, 40):
            nm = f"{rng.choice(FIRST)} {rng.choice(LAST)}"
            self.s.add(m.Lead(name=nm, town=p.town, lat=round(p.lat + rng.uniform(-.01, .01), 5),
                              lon=round(p.lon + rng.uniform(-.01, .01), 5), near_project_id=p.project_id))

    def tags(self, active):
        for e in self.s.exec(select(m.Employee)).all():
            self.s.add(m.RfidTag(uid=f"04:E{e.employee_id[1:]}:A1", kind="employee", ref=e.employee_id))
        for v in self.s.exec(select(m.Vehicle)).all():
            self.s.add(m.RfidTag(uid=f"04:V{v.vehicle_id[1:]}:B2", kind="vehicle", ref=v.vehicle_id))
        for p in active:
            self.s.add(m.RfidTag(uid=f"04:K{p.project_id[1:]}:C3", kind="kit", ref=p.project_id))


def extend_catalogue_and_staff(s: Session):
    """Three-phase parts (grid-connected kits) and the technical team (engineers + manager)."""
    from app.passwords import hash_password
    from app.seed import INITIAL_PASSWORD
    for sku, name, brand, slot, led, stock, mn, cost, wt in [
        ("INV-T6", "Inverter 3-phase 6 kW", "SolaX X3-Boost 6K", "B1-12", 12, 6, 2, 3400, 22.0),
        ("INV-T10", "Inverter 3-phase 10 kW", "SolaX X3-Boost 10K", "B1-13", 13, 4, 2, 4600, 26.0),
        ("BRK-AC4-16", "AC breaker 4P 16 A curve C", "Legrand", "B1-14", 14, 30, 10, 95, 0.4),
        ("BRK-AC4-20", "AC breaker 4P 20 A curve C", "Legrand", "B1-15", 15, 30, 10, 105, 0.4),
    ]:
        if not s.get(m.Item, sku):
            s.add(m.Item(sku=sku, name=name, brand=brand, category="inverter" if sku.startswith("INV") else "breaker", warehouse="W2",
                         shelf_slot=slot, led_index=led, unit="pcs", stock_qty=stock, min_stock=mn, unit_cost_tnd=cost, weight_kg=wt,
                         supplier_id="S01" if sku.startswith("INV") else "S02", lead_time_days=7 if sku.startswith("INV") else 3,
                         rated_w=6000 if sku == "INV-T6" else 10000 if sku == "INV-T10" else None))
    for eid, name, role, app_role in [("E16", "Yosra Ghariani", "Technical engineer", "tech_eng"),
                                      ("E17", "Hamza Abdelkefi", "Technical engineer", "tech_eng"),
                                      ("E18", "Leila Frikha", "Technical manager", "tech_mgr"),
                                      ("E19", "Ahmad Ben Salah", "Project manager", "pm"),
                                      ("E20", "Nesrine Ghorbel", "Administrator", "admin"),
                                      ("E21", "Karim Feki", "Finance officer", "finance")]:
        if not s.get(m.Employee, eid):
            s.add(m.Employee(employee_id=eid, name=name, role=role, team="Technical", licence="B", home_town="Sfax",
                             hire_date=date(2022, 9, 1), performance_score_start=80, app_role=app_role,
                             password_hash=hash_password(INITIAL_PASSWORD)))
    s.flush()


def seed_requests(s: Session, in_progress: list):
    """One client request at each stage of the new front of the flow."""
    from app import constants
    from app.services import requests_flow as flow
    from app.engines.m8_sizing import size
    pm = s.get(m.Employee, "E01")
    codes = iter(["SFX7Q2M9KA", "GFS4N8T2RB", "THY9C3L5WD", "MDN2H7P4QE", "SKE5V1R8MF", "AGR3K6W2ZT", "QTE8P2L6XN"])

    def new(name, phone, address, lat, lon):
        r = flow.create(s, name, phone, address, lat, lon)
        r.tracking_code, r.is_simulated = next(codes), True
        r.created_at = NOW - timedelta(hours=rng.randint(3, 40))
        return r

    def info(addr, months, phase, L, W, inc=0):
        return {"consumption": {"monthly_kwh": months, "increase_pct": inc},
                "property": {"address": addr, "roof_type": "concrete", "length_m": L, "width_m": W, "age_years": 12, "condition": "good", "shading": "none"},
                "electrical": {"phase": phase, "main_breaker_a": 40 if phase == "three" else 32},
                "preferences": {"system": "grid", "inverter_location": "garage wall"},
                "documents": {"ownership": True, "cin": True, "steg": True}}

    new("Ahmed Ben Salem", "+216 98 412 377", "Route de Tunis km 7, Sakiet Eddaier", 34.8031, 10.7962)
    new("Hela Mabrouk", "+216 55 230 118", "Cité Ennour, Gafsa", 34.4250, 8.7842)
    r3 = new("Karim Jaziri", "+216 22 765 904", "Avenue Habib Bourguiba, Thyna", 34.6779, 10.6981)
    flow.accept(s, r3, pm, "E16", datetime.combine(TODAY + timedelta(days=1), datetime.min.time()) + timedelta(hours=9, minutes=30))
    r4 = new("Sonia Trabelsi", "+216 29 118 556", "Route de Djerba, Médenine", 33.3540, 10.5050)
    flow.accept(s, r4, pm, None, None)
    from app.services import chatbot
    s.add(m.ChatMessage(request_id=r4.request_id, sender="client", text="Photo sent"))
    s.add(m.ChatMessage(request_id=r4.request_id, sender="bot", text="STEG electricity bill recognised. " + chatbot.STEPS[1][2]))
    s.add(m.ChatMessage(request_id=r4.request_id, sender="client", text="310 290 280 300 360 520 640 690 560 380 300 320"))
    s.add(m.ChatMessage(request_id=r4.request_id, sender="bot", text=chatbot.STEPS[2][2]))
    r4.chat_step = 2
    r4.info = json.dumps({"consumption": {"monthly_kwh": [310, 290, 280, 300, 360, 520, 640, 690, 560, 380, 300, 320]},
                          "property": {"address": r4.address}, "electrical": {}, "preferences": {"system": "grid"}, "documents": {}})
    r5 = new("Mohamed Ali Kchaou", "+216 50 902 431", "Rue de Gabès km 4, Sfax", 34.7180, 10.7420)
    flow.accept(s, r5, pm, "E17", NOW + timedelta(days=1))
    r5.visit_at = NOW - timedelta(hours=5)  # the visit already took place this morning
    flow.complete_info(s, r5, info(r5.address, [620, 580, 560, 600, 720, 980, 1240, 1310, 1050, 760, 610, 640], "three", 14, 11, 10), "E17")
    r6 = new(in_progress[0].client_id and s.get(m.Client, in_progress[0].client_id).client_name, "+216 97 340 221",
             f"{in_progress[0].town}", in_progress[0].lat, in_progress[0].lon)
    r6.channel, r6.engineer_id, r6.status, r6.project_id = "survey", "E16", "APPROVED", in_progress[0].project_id
    r6.info = json.dumps(info(in_progress[0].town, [300, 280, 270, 290, 350, 480, 600, 640, 520, 360, 290, 300], "single", 10, 8))
    r6.kit = json.dumps(size(json.loads(r6.info), constants.get_all(s)).as_dict())
    r6.financing, r6.signed_name, r6.signed_at = "cash", r6.name, NOW - timedelta(days=3)
    for t in ("Request accepted. Technical engineer Yosra will visit.", "All information received. We are designing your solar system.",
              f"Quotation accepted and signed (cash). Project {in_progress[0].project_id} is created; we now prepare your STEG file."):
        flow.event(s, r6, t, "E01")
    r7 = new("Nadia Ellouze", "+216 24 551 870", "Route de Mahdia km 6, Sfax", 34.7610, 10.7690)
    flow.accept(s, r7, pm, "E16", NOW + timedelta(days=1))
    r7.visit_at = NOW - timedelta(days=1, hours=2)
    flow.complete_info(s, r7, info(r7.address, [410, 380, 360, 390, 470, 650, 820, 870, 690, 480, 400, 420], "single", 12, 9, 5), "E16")
    flow.approve(s, r7, s.get(m.Employee, "E18"))


def request_times(s: Session):
    """Seeded requests: spread each request's updates between its creation and now, and date the
    notifications from the same moments. Notifications about work already done are read."""
    import re
    reqs = {r.request_id: r for r in s.exec(select(m.InstallRequest)).all()}
    first_by = {}
    for r in reqs.values():
        evs = s.exec(select(m.RequestEvent).where(m.RequestEvent.request_id == r.request_id).order_by(m.RequestEvent.id)).all()
        end = NOW - timedelta(minutes=rng.randint(20, 90))
        step = (end - r.created_at) / max(len(evs), 1)
        for i, e in enumerate(evs):
            e.ts = r.created_at + step * i
        for c in s.exec(select(m.ChatMessage).where(m.ChatMessage.request_id == r.request_id).order_by(m.ChatMessage.id)).all():
            c.ts = min(end, (evs[1].ts if len(evs) > 1 else r.created_at) + timedelta(minutes=2 * c.id % 50))
        r.updated_at = evs[-1].ts if evs else r.created_at
        first_by[r.request_id] = evs
    stage = {"New installation request": ("SUBMITTED", 0), "Site visit": ("SURVEY_SCHEDULED", 1), "Kit to review": ("KIT_PROPOSED", -2),
             "Quotation sent": ("QUOTE_SENT", -1)}
    for n in s.exec(select(m.Notification)).all():
        mm = re.search(r"R\d{4}", n.title)
        if not mm or mm.group(0) not in reqs:
            continue
        r, evs = reqs[mm.group(0)], first_by[mm.group(0)]
        if n.title.startswith("Site visit") and r.visit_at:
            n.title = f"Site visit {r.request_id} on {r.visit_at:%a %d %b %H:%M}"
        for prefix, (status, idx) in stage.items():
            if n.title.startswith(prefix):
                n.ts = r.created_at if idx == 0 or not evs else evs[idx].ts
                if r.status != status:
                    n.read, n.read_at = True, n.ts + timedelta(minutes=rng.randint(5, 120))


def scenario_start(s: Session):
    """Starting situation of the regional scenario: one completed installation in Mahdia (with its trip)."""
    from app.engines.m3_dispatch import W1, road_km
    if s.exec(select(m.Project).where(m.Project.town == "Mahdia", m.Project.state.in_(["AFTER_SALES", "ARCHIVED"]))).first():  # type: ignore[attr-defined]
        return
    p = s.exec(select(m.Project).where(m.Project.state == "AFTER_SALES", m.Project.town == "Sfax ville").order_by(m.Project.project_id)).first()
    if not p:
        return
    p.town, p.lat, p.lon = "Mahdia", 35.5047, 11.0622
    p.est_road_km_from_W1 = round(road_km(W1, (p.lat, p.lon)), 1)
    c = s.get(m.Client, p.client_id)
    c.town, c.lat, c.lon = p.town, p.lat, p.lon
    for d in s.exec(select(m.Dispatch).where(m.Dispatch.project_id == p.project_id)).all():
        d.km = round(2 * p.est_road_km_from_W1, 1)


def payment_history(s: Session):
    """Validated payments behind every project's paid percentage: deposit at the start, balance at the final check."""
    for p in s.exec(select(m.Project)).all():
        if s.exec(select(m.Payment).where(m.Payment.project_id == p.project_id)).first() or not p.contract_value_tnd:
            continue
        ev = {e.to_state: e.ts for e in s.exec(select(m.Event).where(m.Event.project_id == p.project_id, m.Event.to_state != None))}  # noqa: E711
        start = ev.get("NEW") or p.created_at
        dep = round(p.contract_value_tnd * p.payment_pct / 100, 1)
        method = rng.choice(["transfer", "cheque", "cash"])
        if dep:
            s.add(m.Payment(project_id=p.project_id, amount_tnd=dep, kind="deposit" if p.payment_pct < 100 else "balance", method=method,
                            reference=f"{method[:3].upper()}-{rng.randint(10000, 99999)}", received_at=start, recorded_by="E01",
                            status="validated", validated_by="E21", validated_at=start + timedelta(hours=rng.randint(2, 30))))
        if p.remaining_paid and p.payment_pct < 100:
            t = ev.get("DONE") or NOW
            s.add(m.Payment(project_id=p.project_id, amount_tnd=round(p.contract_value_tnd - dep, 1), kind="balance", method="transfer",
                            reference=f"TRA-{rng.randint(10000, 99999)}", received_at=t - timedelta(hours=3), recorded_by="E01",
                            status="validated", validated_by="E21", validated_at=t - timedelta(hours=1)))
            p.payment_pct = 100


def admin_history(s: Session):
    """STEG / ANME file and commissioning tests for the existing projects, consistent with their dates."""
    finished = {"DONE", "AFTER_SALES", "ARCHIVED"}
    for p in s.exec(select(m.Project)).all():
        ev = {e.to_state: e.ts for e in s.exec(select(m.Event).where(m.Event.project_id == p.project_id, m.Event.to_state != None))}  # noqa: E711
        start = ev.get("NEW") or p.created_at
        if p.steg_status == "approved":
            gate = ev.get("STOCK_REQUESTED") or ev.get("ACCEPTED") or min(NOW, start + timedelta(days=12))
            span = max((gate - start).total_seconds(), 3 * 3600)
            for i, step in enumerate(("file_ready", "submitted", "steg_approved")):
                s.add(m.AdminStep(project_id=p.project_id, step=step, user_id="E01", done_at=min(NOW, start + timedelta(seconds=span * (i + 1) / 4))))
        elif rng.random() < 0.6:
            s.add(m.AdminStep(project_id=p.project_id, step="file_ready", user_id="E01", done_at=min(NOW, start + timedelta(hours=6))))
        if p.state in finished:
            d = s.exec(select(m.Dispatch).where(m.Dispatch.project_id == p.project_id).order_by(m.Dispatch.id.desc())).first()
            t0 = (d.install_finished_at if d and d.install_finished_at else ev.get("INSTALLED")) or start
            done = ev.get("DONE") or t0 + timedelta(days=10)
            gap = max((done - t0).total_seconds(), 4 * 3600)
            s.add(m.TestReport(project_id=p.project_id, dispatch_id=d.id if d else None, ts=t0 + timedelta(minutes=20), user_id="E08",
                               dc_voltage_v=round(rng.uniform(320, 420), 1), insulation_mohm=round(rng.uniform(8, 60), 1),
                               earth_ohm=round(rng.uniform(6, 35), 1), ok=True,
                               checks=json.dumps({"polarity": True, "earthing": True, "labels": True, "inverter_on": True})))
            for i, step in enumerate(("reception_requested", "reception_passed", "meter_installed")):
                s.add(m.AdminStep(project_id=p.project_id, step=step, user_id="E01", done_at=t0 + timedelta(seconds=gap * (i + 1) / 4)))


def hr_history(s: Session):
    """Punctuality records of the last weeks (sample data) with a few clear profiles, then the rules' awards.
    Hichem: 5 on time in a row just now (bonus to review); Oussema: 12 in a row; Skander: late 4 times this month."""
    from app.services import hr
    r = random.Random(1414)
    kinds = {"crew": ["departure", "before_photo"], "tech_eng": ["site_visit"], "wh1": ["cart_pick"], "wh2": ["cart_pick"]}
    late_p = {"E07": .05, "E08": .08, "E09": .35, "E10": .1, "E11": .15, "E12": .05, "E13": .06, "E14": .2, "E15": .1,
              "E16": .05, "E17": .18, "E02": .07, "E03": .12}
    tail = {"E07": [False] + [True] * 5, "E12": [False] + [True] * 12, "E16": [True] * 7,
            "E09": [False, True, False, True, False, False, True]}
    for e in hr.people(s):
        ks = kinds.get(e.app_role)
        if not ks or e.employee_id not in late_p:
            continue
        days = [NOW.date() - timedelta(days=d) for d in range(75, 0, -1) if (NOW.date() - timedelta(days=d)).weekday() < 5]
        days = [d for d in days if r.random() < .45]
        pattern = [r.random() >= late_p[e.employee_id] for _ in days]
        t = tail.get(e.employee_id, [])
        if t:
            days = days[: len(days) - len(t)] + [NOW.date() - timedelta(days=d) for d in range(len(t) * 2, 0, -2)]
            pattern = pattern[: len(pattern) - len(t)] + t
        for d, ok in zip(days, pattern):
            kind = r.choice(ks)
            base = {"departure": 8, "before_photo": 10.5, "site_visit": 9 + r.choice([0, 2, 4]), "cart_pick": 8.5}[kind]
            planned = at(d, base)
            margin = {"departure": 10, "before_photo": 30, "site_visit": 120, "cart_pick": 240}[kind]
            delay = (r.uniform(margin + 8, margin + 70) if not ok else r.uniform(-10, margin * .6))
            ref = f"A{r.randint(1, 130):05d}" if kind != "site_visit" else f"R{r.randint(1, 9):04d}"
            rec = hr.record(s, e.employee_id, kind, ref, planned, planned + timedelta(minutes=delay), margin_min=margin, evaluate_now=False)
            rec.is_simulated = True
    s.flush()
    hr.ensure_rules(s)
    for rule in s.exec(select(m.HrRule)).all():
        rule.created_at = NOW - timedelta(days=80)
    hr.evaluate(s, notify_hr=False)
    for a in s.exec(select(m.HrAward)).all():
        a.created_at = NOW - timedelta(hours=2)
        old = "rec" in a.key and s.get(m.TimeRecord, int(a.key.split("rec")[1].split(":")[0])).actual_at < NOW - timedelta(days=6)
        prev = f"{(NOW.replace(day=1) - timedelta(days=1)):%Y-%m}"
        if a.kind == "warning" and a.key.split(":")[1] < prev:
            old = True
        if old or (a.kind == "bonus" and "rec" not in a.key):
            a.status, a.decided_by, a.decided_at = "approved", "E06", NOW - timedelta(days=r.randint(1, 5))
    s.flush()


def run(s: Session):
    extend_catalogue_and_staff(s)
    b = Builder(s)
    done = b.completed()
    active = b.in_progress()
    b.upcoming()
    b.stock_movements()
    b.purchase_orders()
    b.incidents(done)
    b.counts()
    b.leads(done)
    b.tags(active)
    seed_requests(s, active)
    s.flush()
    request_times(s)
    scenario_start(s)
    admin_history(s)
    payment_history(s)
    hr_history(s)
    s.commit()
    from app.accounts import assign
    accounts = assign(s)
    s.commit()
    return {"completed": len(done), "in_progress": len(active), "accounts": accounts}


if __name__ == "__main__":
    from app.db import engine

    with Session(engine) as s:
        print(run(s))
