"""Import the base seed (data/seed/*.csv) into the database.

The CSV files are the fake GPC Sfax knowledge base. They are imported unchanged; only derived
fields (rated_w, app_role) are added. History is added later by scripts/seed_history.py.
"""
import csv
import re
from datetime import date
from pathlib import Path

from sqlmodel import Session, SQLModel, select

from . import models as m
from .config import settings
from .constants import seed_settings
from .passwords import hash_password

# Initial password for every seeded account (README). Change it on a real deployment.
INITIAL_PASSWORD = "gpc2026"

# Seeded user -> app role (section 5 of the brief)
APP_ROLES = {"E01": "pm", "E02": "wh1", "E03": "wh2", "E04": "purchasing", "E05": "commercial", "E06": "hr"}

# Unique box colours for merged cards. Blue, orange and red are reserved (warehouses, incidents).
BOX_COLORS = {
    "teal": "#2A9D8F", "plum": "#7B3F72", "olive": "#6B7A2A", "ochre": "#C9A227",
    "slate": "#4A5A6A", "rose": "#C2577A", "moss": "#3E6B48", "graphite": "#3B3B3B",
}

# Progress per state (section 6). One table, used by the state machine and the seed.
PROGRESS = {
    "NEW": 0, "DATE_PROPOSED": 5, "ACCEPTED": 10, "STOCK_REQUESTED": 15, "PARTIAL_PICKED": 25,
    "MERGED": 55, "DISPATCH_APPROVED": 70, "LOADED": 85, "ON_SITE": 90, "INSTALLED": 95,
    "DONE": 100, "AFTER_SALES": 100, "ARCHIVED": 100,
}


def rows(name: str, seed_dir: Path | None = None):
    with open((seed_dir or settings.seed_dir) / name, encoding="utf-8") as f:
        yield from csv.DictReader(f)


def d(s: str) -> date | None:
    return date.fromisoformat(s) if s else None


def rated_w(name: str) -> int | None:
    """'PV panel 450 W' -> 450, 'Inverter 1-phase 3.6 kW' -> 3600."""
    mt = re.search(r"([\d.]+)\s*(kW|W)\b", name)
    if not mt:
        return None
    v = float(mt.group(1))
    return int(round(v * 1000 if mt.group(2) == "kW" else v))


def import_base(s: Session, seed_dir: Path | None = None):
    for r in rows("warehouses.csv", seed_dir):
        s.add(m.Warehouse(**{**r, "lat": float(r["lat"]), "lon": float(r["lon"]), "led_slots": int(r["led_slots"])}))
    for r in rows("suppliers.csv", seed_dir):
        s.add(m.Supplier(supplier_id=r["supplier_id"], name=r["name"], supplies=r["supplies"],
                         lead_time_days=int(r["lead_time_days"]), quality_score_10=float(r["quality_score_10"])))
    for r in rows("employees.csv", seed_dir):
        s.add(m.Employee(
            employee_id=r["employee_id"], name=r["name"], role=r["role"], team=r["team"],
            is_driver=r["is_driver"] == "1", licence=r["licence"], electrician_certified=r["electrician_certified"] == "1",
            home_town=r["home_town"], hire_date=d(r["hire_date"]), performance_score_start=int(r["performance_score_start"]),
            status=r["status"], app_role=APP_ROLES.get(r["employee_id"], "crew"), password_hash=hash_password(INITIAL_PASSWORD)))
    s.flush()
    for r in rows("employee_unavailability.csv", seed_dir):
        s.add(m.EmployeeUnavailability(employee_id=r["employee_id"], date_from=d(r["date_from"]),
                                       date_to=d(r["date_to"]), reason=r["reason"]))
    for r in rows("vehicles.csv", seed_dir):
        s.add(m.Vehicle(vehicle_id=r["vehicle_id"], brand=r["brand"], model=r["model"], type=r["type"],
                        plate_fake=r["plate_fake"], max_persons=int(r["max_persons"]),
                        max_payload_kg=float(r["max_payload_kg"]), fuel_l_per_100km=float(r["fuel_l_per_100km"]),
                        gps_device=r["gps_device"], status=r["status"]))
    s.flush()
    for r in rows("vehicle_unavailability.csv", seed_dir):
        s.add(m.VehicleUnavailability(vehicle_id=r["vehicle_id"], date_from=d(r["date_from"]),
                                      date_to=d(r["date_to"]), reason=r["reason"]))
    for r in rows("items.csv", seed_dir):
        s.add(m.Item(sku=r["sku"], name=r["name"], brand=r["brand"], category=r["category"], warehouse=r["warehouse"],
                     shelf_slot=r["shelf_slot"], led_index=int(r["led_index"]), unit=r["unit"],
                     stock_qty=int(r["stock_qty"]), min_stock=int(r["min_stock"]), unit_cost_tnd=float(r["unit_cost_tnd"]),
                     weight_kg=float(r["weight_kg"]), supplier_id=r["supplier_id"],
                     lead_time_days=int(r["lead_time_days"]),
                     rated_w=rated_w(r["name"]) if r["category"] in ("panel", "inverter") else None))
    s.flush()
    for r in rows("bom_templates.csv", seed_dir):
        s.add(m.BomTemplateLine(template_id=r["template_id"], sku=r["sku"], qty=int(r["qty"])))
    for r in rows("clients.csv", seed_dir):
        s.add(m.Client(client_id=r["client_id"], client_name=r["client_name"], town=r["town"],
                       lat=float(r["lat"]), lon=float(r["lon"]), payment_pct=int(r["payment_pct"])))
    s.flush()
    for r in rows("projects.csv", seed_dir):
        p = m.Project(
            project_id=r["project_id"], client_id=r["client_id"], town=r["town"], lat=float(r["lat"]), lon=float(r["lon"]),
            template_id=r["template_id"], kwp=float(r["kwp"]), requested_date=d(r["requested_date"]),
            payment_pct=int(r["payment_pct"]), steg_status=r["steg_status"],
            est_road_km_from_W1=float(r["est_road_km_from_W1"]), est_load_weight_kg=float(r["est_load_weight_kg"]),
            install_hours=int(r["install_hours"]), contract_value_tnd=float(r["contract_value_tnd"]),
            state="NEW", progress_pct=int(r["progress_pct"]))
        s.add(p)
    s.flush()
    for p in s.exec(select(m.Project)).all():
        for b in s.exec(select(m.BomTemplateLine).where(m.BomTemplateLine.template_id == p.template_id)).all():
            s.add(m.ProjectLine(project_id=p.project_id, sku=b.sku, qty=b.qty))
    for r in rows("incidents.csv", seed_dir):
        # The 4 scenario incidents are dated December: they feed the simulation, they are not open tickets.
        s.add(m.Incident(incident_id=r["incident_id"], project_id=r["project_id"], date=d(r["date"]), type=r["type"],
                         baseline_cost_tnd_fake=float(r["baseline_cost_tnd_fake"]), description=r["description"],
                         status="scenario", is_scenario=True))
    for r in rows("rules.csv", seed_dir):
        s.add(m.Rule(**r))
    s.commit()
    seed_settings(s)


def reset_db(engine):
    SQLModel.metadata.drop_all(engine)
    SQLModel.metadata.create_all(engine)
