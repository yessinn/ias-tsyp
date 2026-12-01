"""Single place for engine weights and constants. Defaults here; live values in the `setting` table
(editable on the admin page). Every value marked (assumption) must be confirmed with GPC.
"""
from sqlmodel import Session, select

DEFAULTS: dict[str, tuple[str, str, str]] = {
    # key: (value, group, description)
    # --- M1 compatibility (R04, R05)
    "dc_ac_min": ("0.9", "M1", "Minimum DC/AC ratio (panel W / inverter W)"),
    "dc_ac_max": ("1.3", "M1", "Maximum DC/AC ratio"),
    "breaker_factor": ("1.25", "M1", "AC breaker >= factor x inverter W / voltage"),
    "grid_voltage": ("230", "M1", "Single-phase grid voltage, V"),
    # --- M2 ranking (R10)
    "w_crew": ("0.25", "M2", "Weight: crew availability on launch date"),
    "w_distance": ("0.20", "M2", "Weight: proximity to W1"),
    "w_payment": ("0.25", "M2", "Weight: payment (100% = 1, 50% = 0.5)"),
    "w_stock": ("0.15", "M2", "Weight: stock readiness"),
    "w_urgency": ("0.15", "M2", "Weight: urgency (days to requested date)"),
    "distance_ref_km": ("200", "M2", "Distance where proximity score reaches 0"),
    "urgency_ref_days": ("30", "M2", "Days ahead where urgency score reaches 0"),
    # --- M3 dispatch
    "fuel_price_tnd_l": ("2.525", "M3", "Diesel price, TND per litre (assumption)"),
    "labor_rate_tnd_h": ("12", "M3", "Crew labour cost, TND per person-hour (assumption)"),
    "late_penalty_tnd_day": ("150", "M3", "Penalty per day late vs requested date (assumption)"),
    "speed_kmh": ("60", "M3", "Average road speed"),
    "departure_hour": ("8", "M3", "Departure time from warehouse"),
    "workday_hours": ("10", "M3", "Max trip length including install, hours"),
    "hr_grace_min": ("10", "people", "Margin before a commitment counts as late, minutes"),
    "hr_visit_margin_min": ("120", "people", "Site visit: survey sent within this time after the planned visit, minutes"),
    "hr_pick_hours": ("4", "people", "Warehouse: cart approved within this time after it is created, hours"),
    "window_days": ("90", "people", "Punctuality score: period, days"),
    "penalty_min_per_point": ("6", "people", "Score: 1 point less per this many minutes of average delay"),
    "max_delay_penalty": ("15", "people", "Score: largest delay penalty, points"),
    "overnight_tnd_person": ("90", "M3", "Overnight stay on a regional two-day trip, TND per person (assumption)"),
    "join_max_detour_km": ("30", "M3", "Join two projects if the extra km is at most this (R09)"),
    "reject_cost_per_kwp": ("400", "M3", "Defer a trip whose cost per kWp exceeds this (assumption)"),
    "driver_rest_hours": ("24", "M3", "Rest between two trips for a driver (R07)"),
    "ferry_minutes": ("60", "M3", "Sfax-Kerkennah ferry, one way incl. boarding (assumption)"),
    "ferry_cost_tnd": ("40", "M3", "Ferry ticket for one vehicle, round trip (assumption)"),
    "crew_size": ("3", "M3", "Default crew size per trip"),
    # --- M4 forecast
    "forecast_alpha": ("0.3", "M4", "Exponential smoothing factor"),
    "safety_days": ("5", "M4", "Safety stock in days of demand"),
    "review_days": ("30", "M4", "Reorder covers lead time + this many days of demand"),
    "rising_threshold": ("1.3", "M4", "Rising-demand flag if last 14 d > threshold x previous 14 d"),
    # --- M8 sizing and client requests
    "specific_yield": ("1600", "M8", "Yearly production per kWp in Sfax, kWh/kWp (assumption)"),
    "usable_roof_ratio": ("0.6", "M8", "Share of the roof area usable for panels (setbacks, access)"),
    "survey_radius_km": ("100", "M8", "Site visit by a technical engineer up to this road distance from Sfax; chatbot beyond"),
    # --- M9 quotation (all prices are assumptions, edit them here)
    "margin_pct": ("25", "M9", "Margin on equipment cost, % (assumption)"),
    "labour_tnd_per_kwp": ("300", "M9", "Installation labour, TND per kWp (assumption)"),
    "admin_fees_tnd": ("250", "M9", "STEG file, reception and metering fees, TND (assumption)"),
    "vat_pct": ("19", "M9", "VAT on the quotation, % (assumption)"),
    "tariff_tnd_kwh": ("0.30", "M9", "Average STEG price paid per kWh by a household, TND (assumption)"),
    "prosol_subsidy_tnd_per_kwp": ("500", "M9", "ANME PROSOL Elec subsidy, TND per kWp (assumption)"),
    "prosol_subsidy_cap_tnd": ("1500", "M9", "ANME PROSOL Elec subsidy cap, TND (assumption)"),
    "deposit_cash_pct": ("50", "M9", "Deposit at signature when paying cash, %"),
    "deposit_prosol_pct": ("30", "M9", "Deposit at signature with PROSOL, %"),
    "quote_valid_days": ("30", "M9", "Quotation validity, days"),
    # --- field traceability
    "before_photo_max_min": ("30", "crew", "Maximum minutes between arrival on site and the before photo"),
    # --- commissioning tests
    "test_min_insulation_mohm": ("1", "tests", "Minimum DC insulation resistance, MΩ"),
    "test_max_earth_ohm": ("100", "tests", "Maximum earth resistance, Ω (assumption)"),
    "test_max_dc_v": ("1000", "tests", "Maximum DC string voltage (breaker and cable rating), V"),
    # --- M10 regional grouping
    "regional_km_from_w1": ("100", "M10", "A project is regional beyond this road distance from W1, km"),
    "group_radius_km": ("100", "M10", "Regional group: projects within this straight-line distance, km"),
    "group_min_pct": ("50", "M10", "Minimum validated payment to join a regional group, %"),
    # --- workflow
    "idle_alert_minutes": ("2880", "workflow", "Idle alert after this long in DATE_PROPOSED (48 h)"),
    "idle_alert_minutes_test": ("1", "workflow", "Idle alert in test mode, minutes"),
    "warranty_months": ("24", "workflow", "Default warranty length (assumption)"),
    # --- simulation
    "wrong_pick_prob": ("0.03", "simulation", "Manual wrong-pick probability for look-alike items (assumption)"),
}


def seed_settings(s: Session):
    from .models import Setting
    for k, (v, g, d) in DEFAULTS.items():
        if not s.get(Setting, k):
            s.add(Setting(key=k, value=v, group=g, description=d))
    s.commit()


def get_all(s: Session | None = None) -> dict[str, float]:
    """Live constants as floats (falls back to defaults if the DB has no row)."""
    vals = {k: float(v[0]) for k, v in DEFAULTS.items()}
    if s is not None:
        from .models import Setting
        for row in s.exec(select(Setting)).all():
            try:
                vals[row.key] = float(row.value)
            except ValueError:
                pass
    return vals
