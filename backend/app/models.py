"""All database tables. Base tables mirror data/seed/*.csv; the rest are added by the ERP.

Every row created by a seed script has is_simulated=True (shown as "Simulated data" in the UI).
"""
from datetime import date, datetime
from typing import Optional

from pydantic import NaiveDatetime

from sqlmodel import Field, SQLModel


def utcnow() -> datetime:
    """Local wall-clock time (one server in Sfax)."""
    return datetime.now().replace(microsecond=0)


def today() -> date:
    return utcnow().date()


# ---------------------------------------------------------------- base (from CSV)
class Employee(SQLModel, table=True):
    employee_id: str = Field(primary_key=True)
    name: str
    role: str
    team: str
    email: Optional[str] = Field(default=None, index=True, unique=True)  # first.last.<role>@gpc.com
    is_driver: bool = False
    licence: str = ""  # "B" or "B,C"
    electrician_certified: bool = False
    home_town: str = ""
    hire_date: Optional[date] = None
    performance_score_start: int = 0
    status: str = "active"
    app_role: str = "crew"  # pm | wh1 | wh2 | purchasing | commercial | hr | crew
    gps_consent_at: Optional[NaiveDatetime] = None
    password_hash: str = ""  # PBKDF2 (see passwords.py); never returned by the API
    must_change_password: bool = False  # set when an admin creates the account or resets its password
    sessions_valid_after: Optional[NaiveDatetime] = None  # tokens issued before this are refused (password change)
    is_simulated: bool = True


class EmployeeUnavailability(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    employee_id: str = Field(foreign_key="employee.employee_id", index=True)
    date_from: date
    date_to: date
    reason: str


class Vehicle(SQLModel, table=True):
    vehicle_id: str = Field(primary_key=True)
    brand: str
    model: str
    type: str
    plate_fake: str
    max_persons: int
    max_payload_kg: float
    fuel_l_per_100km: float
    gps_device: str
    status: str = "available"
    is_simulated: bool = True


class VehicleUnavailability(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    vehicle_id: str = Field(foreign_key="vehicle.vehicle_id", index=True)
    date_from: date
    date_to: date
    reason: str


class Warehouse(SQLModel, table=True):
    warehouse_id: str = Field(primary_key=True)
    name: str
    type: str
    town: str
    lat: float
    lon: float
    card_color: str
    manager_id: str
    led_slots: int


class Supplier(SQLModel, table=True):
    supplier_id: str = Field(primary_key=True)
    name: str
    supplies: str
    lead_time_days: int
    quality_score_10: float


class Item(SQLModel, table=True):
    sku: str = Field(primary_key=True)
    name: str
    brand: str
    category: str
    warehouse: str = Field(foreign_key="warehouse.warehouse_id", index=True)
    shelf_slot: str
    led_index: int
    unit: str
    stock_qty: int
    min_stock: int
    unit_cost_tnd: float
    weight_kg: float
    supplier_id: str = Field(foreign_key="supplier.supplier_id")
    lead_time_days: int
    rated_w: Optional[int] = None  # panels: from name; inverters: from name (kW -> W)


class BomTemplateLine(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    template_id: str = Field(index=True)
    sku: str = Field(foreign_key="item.sku")
    qty: int


class Client(SQLModel, table=True):
    client_id: str = Field(primary_key=True)
    client_name: str
    town: str
    lat: float
    lon: float
    payment_pct: int
    is_simulated: bool = True


class Project(SQLModel, table=True):
    project_id: str = Field(primary_key=True)
    client_id: str = Field(foreign_key="client.client_id", index=True)
    town: str
    lat: float
    lon: float
    template_id: str
    kwp: float
    requested_date: Optional[date] = None
    launch_date: Optional[date] = None
    payment_pct: int = 50
    remaining_paid: bool = False
    steg_status: str = "pending"  # pending | approved
    est_road_km_from_W1: float = 0
    est_load_weight_kg: float = 0
    install_hours: int = 7
    contract_value_tnd: float = 0
    ready_notified: bool = False  # PM told once that this project is ready for planning
    client_date: str = ""  # "" | proposed | accepted | other: the client's answer to the proposed launch date
    state: str = Field(default="NEW", index=True)
    progress_pct: int = 0
    box_color: Optional[str] = None  # unique colour once carts are merged
    ticket_id: Optional[str] = None  # open incident (red ticket)
    state_since: NaiveDatetime = Field(default_factory=utcnow)
    idle_alerts_sent: int = 0
    warranty_months: int = 24
    warranty_end: Optional[date] = None
    created_at: NaiveDatetime = Field(default_factory=utcnow)
    is_simulated: bool = True


class ProjectLine(SQLModel, table=True):
    """Materials the project needs (copied from the BOM template, editable)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: str = Field(foreign_key="project.project_id", index=True)
    sku: str = Field(foreign_key="item.sku")
    qty: int


class Incident(SQLModel, table=True):
    incident_id: str = Field(primary_key=True)
    project_id: str = Field(foreign_key="project.project_id", index=True)
    date: date
    type: str
    baseline_cost_tnd_fake: float = 0
    description: str = ""
    status: str = "open"  # open | closed
    raised_by: Optional[str] = None
    is_scenario: bool = False
    is_simulated: bool = True


class Rule(SQLModel, table=True):
    rule_id: str = Field(primary_key=True)
    area: str
    rule: str
    type: str


# ---------------------------------------------------------------- ERP tables
class Cart(SQLModel, table=True):
    """One pick list per warehouse per project (or per incident ticket)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: str = Field(foreign_key="project.project_id", index=True)
    warehouse: str = Field(foreign_key="warehouse.warehouse_id", index=True)
    status: str = "open"  # open | approved
    ticket_id: Optional[str] = None
    created_at: NaiveDatetime = Field(default_factory=utcnow)
    approved_at: Optional[NaiveDatetime] = None
    approved_by: Optional[str] = None


class CartLine(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    cart_id: int = Field(foreign_key="cart.id", index=True)
    sku: str = Field(foreign_key="item.sku")
    qty_needed: int
    qty_picked: int = 0
    direction: str = "retrieve"  # retrieve (out of stock) | add (back into stock)
    scan_ok: bool = False


class StockMovement(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    sku: str = Field(foreign_key="item.sku", index=True)
    qty: int  # negative = out
    reason: str  # cart | purchase | count | seed
    ref: str = ""
    ts: NaiveDatetime = Field(default_factory=utcnow, index=True)
    is_simulated: bool = False


class Dispatch(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: str = Field(foreign_key="project.project_id", index=True)
    trip_id: str = Field(index=True)  # two joined projects share a trip_id
    trip_order: int = 1
    date: date
    vehicle_id: str = Field(foreign_key="vehicle.vehicle_id")
    status: str = "proposed"  # proposed | approved | rejected | done
    reason: str = ""
    cost_tnd: float = 0
    km: float = 0
    planned_departure: Optional[NaiveDatetime] = None
    planned_arrival: Optional[NaiveDatetime] = None
    planned_return: Optional[NaiveDatetime] = None
    departed_at: Optional[NaiveDatetime] = None
    arrived_at: Optional[NaiveDatetime] = None
    arrived_lat: Optional[float] = None
    arrived_lon: Optional[float] = None
    install_started_at: Optional[NaiveDatetime] = None
    install_finished_at: Optional[NaiveDatetime] = None
    returned_at: Optional[NaiveDatetime] = None
    is_simulated: bool = False


class DispatchCrew(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    dispatch_id: int = Field(foreign_key="dispatch.id", index=True)
    employee_id: str = Field(foreign_key="employee.employee_id", index=True)
    is_driver: bool = False


class Event(SQLModel, table=True):
    """Audit log: who did what, when. Every state change writes one."""
    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: Optional[str] = Field(default=None, index=True)
    type: str
    user_id: str
    detail: str = ""
    from_state: Optional[str] = None
    to_state: Optional[str] = None
    ts: NaiveDatetime = Field(default_factory=utcnow, index=True)


class Photo(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: str = Field(foreign_key="project.project_id", index=True)
    kind: str  # before | after
    file_name: str  # random name on disk
    taken_by: str
    lat: Optional[float] = None
    lon: Optional[float] = None
    ts: NaiveDatetime = Field(default_factory=utcnow)
    is_simulated: bool = False


class Notification(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    to_role: Optional[str] = Field(default=None, index=True)
    to_user: Optional[str] = Field(default=None, index=True)
    kind: str = "info"  # info | risk | blocked
    title: str
    body: str = ""
    project_id: Optional[str] = None
    link: str = ""  # page that shows the content, opened by a click
    read: bool = False
    read_at: Optional[NaiveDatetime] = None
    ts: NaiveDatetime = Field(default_factory=utcnow)


class PurchaseOrder(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    supplier_id: str = Field(foreign_key="supplier.supplier_id", index=True)
    sku: str = Field(foreign_key="item.sku")
    qty: int
    ordered_on: date
    expected_on: date
    received_on: Optional[date] = None
    status: str = "open"  # open | received
    is_simulated: bool = True


class RfidTag(SQLModel, table=True):
    uid: str = Field(primary_key=True)
    kind: str  # employee | vehicle | kit
    ref: str  # employee_id | vehicle_id | project_id


class InventoryCount(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    kind: str  # full | rotating
    warehouse: str
    sku: str = Field(foreign_key="item.sku")
    expected_qty: int
    counted_qty: int
    counted_by: str
    ts: NaiveDatetime = Field(default_factory=utcnow)
    is_simulated: bool = True


class Lead(SQLModel, table=True):
    """Prospect leads near successful installs (commercial module, LATER)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str
    town: str
    lat: float
    lon: float
    near_project_id: str
    status: str = "new"
    is_simulated: bool = True


class Setting(SQLModel, table=True):
    """Engine weights and constants, editable on the admin page."""
    key: str = Field(primary_key=True)
    value: str
    group: str = "general"
    description: str = ""


# ---------------------------------------------------------------- client requests (portal, survey, chatbot)
class InstallRequest(SQLModel, table=True):
    """A client's installation request, from the portal until it becomes a project."""
    request_id: str = Field(primary_key=True)  # R0001
    tracking_code: str = Field(index=True, unique=True)  # given to the client, opens the tracking page
    name: str
    phone: str
    address: str = ""
    lat: float
    lon: float
    distance_km: float = 0  # road estimate from W1
    channel: str = ""  # survey (<= 100 km) | chatbot (> 100 km)
    status: str = Field(default="SUBMITTED", index=True)
    engineer_id: Optional[str] = None
    visit_at: Optional[NaiveDatetime] = None
    info: str = "{}"  # JSON: the 5 information blocks
    checks: str = "[]"  # JSON: check results (rule or AI)
    kit: str = "{}"  # JSON: automatic sizing result
    chat_step: int = 0
    project_id: Optional[str] = None
    quote: str = "{}"  # quotation (M9) sent to the client after technical approval
    financing: str = ""  # cash | bank | prosol, chosen by the client when accepting
    signed_name: str = ""  # name typed by the client to accept the quotation and contract
    signed_at: Optional[NaiveDatetime] = None
    note: str = ""
    created_at: NaiveDatetime = Field(default_factory=utcnow)
    updated_at: NaiveDatetime = Field(default_factory=utcnow)
    is_simulated: bool = False


class RequestEvent(SQLModel, table=True):
    """Timeline of a request; `public` events are shown to the client."""
    id: Optional[int] = Field(default=None, primary_key=True)
    request_id: str = Field(index=True)
    ts: NaiveDatetime = Field(default_factory=utcnow)
    text: str
    public: bool = True
    user_id: str = "client"


class ChatMessage(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    request_id: str = Field(index=True)
    sender: str  # bot | client
    text: str = ""
    file_id: Optional[int] = None
    ts: NaiveDatetime = Field(default_factory=utcnow)


class RequestFile(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    request_id: str = Field(index=True)
    kind: str  # bill | panel | roof | ownership | cin | steg
    file_name: str  # random name on disk
    check_ok: Optional[bool] = None
    check_note: str = ""
    ts: NaiveDatetime = Field(default_factory=utcnow)


class AdminStep(SQLModel, table=True):
    """STEG / ANME administrative file of a project: one row per completed step."""
    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: str = Field(foreign_key="project.project_id", index=True)
    step: str  # file_ready | submitted | steg_approved | reception_requested | reception_passed | meter_installed
    done_at: NaiveDatetime = Field(default_factory=utcnow)
    user_id: str = "system"
    note: str = ""


class TestReport(SQLModel, table=True):
    """Electrical tests done by the crew on site before leaving (commissioning)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: str = Field(foreign_key="project.project_id", index=True)
    dispatch_id: Optional[int] = None
    ts: NaiveDatetime = Field(default_factory=utcnow)
    user_id: str = ""
    dc_voltage_v: float = 0
    insulation_mohm: float = 0
    earth_ohm: float = 0
    checks: str = "{}"  # {"polarity": true, "earthing": true, "labels": true, "inverter_on": true}
    ok: bool = False
    reasons: str = "[]"


class Payment(SQLModel, table=True):
    """A payment received from a client (or the bank / ANME). Counts only once validated by finance."""
    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: str = Field(foreign_key="project.project_id", index=True)
    amount_tnd: float
    kind: str = "deposit"  # deposit | balance | bank_loan | subsidy | other
    method: str = "transfer"  # cash | cheque | transfer | card | bank_loan | prosol
    reference: str = ""
    received_at: NaiveDatetime = Field(default_factory=utcnow)
    recorded_by: str = ""
    status: str = Field(default="pending", index=True)  # pending | validated | rejected
    validated_by: Optional[str] = None
    validated_at: Optional[NaiveDatetime] = None
    note: str = ""


class RegionalGroup(SQLModel, table=True):
    """Projects far from Sfax installed together (M10). Proposed by the engine, approved by the PM."""
    group_id: str = Field(primary_key=True)  # G001
    status: str = Field(default="proposed", index=True)  # proposed | approved | rejected
    created_at: NaiveDatetime = Field(default_factory=utcnow)
    decided_at: Optional[NaiveDatetime] = None
    decided_by: Optional[str] = None
    radius_km: float = 100
    reasons: str = "[]"
    note: str = ""


class RegionalGroupMember(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    group_id: str = Field(foreign_key="regionalgroup.group_id", index=True)
    project_id: str = Field(foreign_key="project.project_id", index=True)
    distance_km: float = 0  # straight line to the group's fully paid project


class StockReservation(SQLModel, table=True):
    """Stock set aside for a project before picking (regional group approval). Never counted twice."""
    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: str = Field(foreign_key="project.project_id", index=True)
    sku: str = Field(foreign_key="item.sku")
    qty: int
    group_id: Optional[str] = None
    created_at: NaiveDatetime = Field(default_factory=utcnow)


class DeliveryNote(SQLModel, table=True):
    """Bon de livraison: created when the trip is approved, confirmed by the crew on site with the receiver's name."""
    number: str = Field(primary_key=True)  # BL-2026-0001
    project_id: str = Field(foreign_key="project.project_id", index=True)
    dispatch_id: int = Field(foreign_key="dispatch.id")
    created_at: NaiveDatetime = Field(default_factory=utcnow)
    created_by: str = ""
    lines: str = "{}"  # {sku: qty}
    box_color: Optional[str] = None
    confirmed_at: Optional[NaiveDatetime] = None
    confirmed_by: Optional[str] = None
    received_by: str = ""  # name of the person who received the materials on site


class ProjectMessage(SQLModel, table=True):
    """Conversation between the client (tracking page) and GPC (PM, or the assistant) about one request / project."""
    id: Optional[int] = Field(default=None, primary_key=True)
    request_id: str = Field(foreign_key="installrequest.request_id", index=True)
    sender: str  # client | pm | assistant
    user_id: str = ""
    text: str
    ts: NaiveDatetime = Field(default_factory=utcnow)
    read_by_staff: bool = False
    read_by_client: bool = False


# ---------------------------------------------------------------- HR: punctuality, rules, bonuses
class TimeRecord(SQLModel, table=True):
    """One timed commitment of an employee: planned time vs the time the app recorded (departure, photo, visit, cart)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    employee_id: str = Field(foreign_key="employee.employee_id", index=True)
    kind: str  # departure | before_photo | site_visit | cart_pick
    ref: str = ""  # project, request or cart it belongs to
    planned_at: NaiveDatetime
    actual_at: NaiveDatetime
    late_min: float = 0  # minutes after the planned time plus the allowed margin; <= 0 means on time
    on_time: bool = True
    is_simulated: bool = False


class HrRule(SQLModel, table=True):
    """Bonus or warning rule, editable by HR. kind: streak (N on time in a row), rate (month >= X% on time, at least N
    records), late_count (N late or more in a month: warning)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str
    kind: str
    count: int = 5
    threshold_pct: float = 0
    amount_tnd: float = 0
    scope: str = "all"  # all | crew | tech_eng | warehouse
    active: bool = True
    created_by: str = ""
    created_at: NaiveDatetime = Field(default_factory=utcnow)


class HrAward(SQLModel, table=True):
    """A bonus (prime) or warning produced by a rule; HR approves it, finance pays approved bonuses with the payroll."""
    id: Optional[int] = Field(default=None, primary_key=True)
    employee_id: str = Field(foreign_key="employee.employee_id", index=True)
    rule_id: int = Field(foreign_key="hrrule.id", index=True)
    key: str = Field(index=True, unique=True)  # never the same award twice
    kind: str = "bonus"  # bonus | warning
    amount_tnd: float = 0
    reason: str = ""
    status: str = "proposed"  # proposed | approved | rejected
    decided_by: Optional[str] = None
    decided_at: Optional[NaiveDatetime] = None
    created_at: NaiveDatetime = Field(default_factory=utcnow)
