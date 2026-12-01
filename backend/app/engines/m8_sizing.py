"""M8 Automatic sizing. Pure function: from the 5 information blocks to a kit made only of catalogue items.

  yearly need   = sum(12 monthly kWh) x (1 + expected increase)
  target kWp    = yearly need / specific yield (kWh per kWp per year in Sfax)
  roof limit    = length x width x usable ratio / panel area
  choice        for each inverter of the connection phase and each panel type, the panel count that keeps
                the DC/AC ratio inside [dc_ac_min, dc_ac_max] and fits the roof; keep the closest to target
  breaker       smallest standard rating >= breaker_factor x inverter W / (230 V, or sqrt(3) x 400 V)
  accessories   same per-panel ratios as the GPC templates (rails, clamps, ballast, cables, boxes)
Only grid-connected systems: hybrid and off-grid are not allowed for GPC installations in Tunisia.
"""
import math
from dataclasses import dataclass, field

PANELS = {"PV-450": (450, 2.0), "PV-550": (550, 2.6)}  # W, m2 (typical module area)
INVERTERS = {"single": {"INV-3.6": 3600, "INV-5.0": 5000}, "three": {"INV-T6": 6000, "INV-T10": 10000}}
AC_1P = {16: None, 20: "BRK-AC-20", 25: None, 32: "BRK-AC-32"}
AC_3P = {16: "BRK-AC4-16", 20: "BRK-AC4-20"}
STD = [10, 16, 20, 25, 32, 40, 50, 63]


@dataclass
class Sizing:
    ok: bool
    lines: dict[str, int] = field(default_factory=dict)
    kwp: float = 0
    target_kwp: float = 0
    yearly_kwh: float = 0
    production_kwh: float = 0
    coverage_pct: float = 0
    reasons: list[str] = field(default_factory=list)

    def as_dict(self):
        return self.__dict__


def size(info: dict, c: dict) -> Sizing:
    cons = info.get("consumption", {})
    months = [float(x) for x in cons.get("monthly_kwh", []) if x is not None]
    prop = info.get("property", {})
    elec = info.get("electrical", {})
    phase = elec.get("phase", "single")
    if len(months) != 12:
        return Sizing(False, reasons=["12 monthly consumption values are needed."])
    if info.get("preferences", {}).get("system", "grid") != "grid":
        return Sizing(False, reasons=["Only grid-connected systems are installed (hybrid and off-grid are not allowed)."])
    if phase not in INVERTERS:
        return Sizing(False, reasons=["Connection must be single-phase or three-phase."])
    yearly = sum(months) * (1 + float(cons.get("increase_pct", 0) or 0) / 100)
    target = yearly / c["specific_yield"]
    area = float(prop.get("length_m", 0) or 0) * float(prop.get("width_m", 0) or 0) * c["usable_roof_ratio"]
    best = None
    for inv, inv_w in INVERTERS[phase].items():
        for pv, (pw, parea) in PANELS.items():
            n_min = math.ceil(c["dc_ac_min"] * inv_w / pw)
            n_max = min(math.floor(c["dc_ac_max"] * inv_w / pw), math.floor(area / parea) if area else 0)
            if n_min > n_max:
                continue
            n = min(max(round(target * 1000 / pw), n_min), n_max)
            kwp = n * pw / 1000
            score = (abs(kwp - target), n)
            if best is None or score < best[0]:
                best = (score, inv, inv_w, pv, pw, n, kwp)
    reasons = [f"Yearly need {yearly:,.0f} kWh / {c['specific_yield']:.0f} kWh per kWp = {target:.2f} kWp target.".replace(",", " ")]
    if best is None:
        return Sizing(False, target_kwp=round(target, 2), yearly_kwh=round(yearly),
                      reasons=reasons + [f"Usable roof area {area:.0f} m² is too small for any {phase}-phase kit in the catalogue."])
    _, inv, inv_w, pv, pw, n, kwp = best
    volt = 230 if phase == "single" else math.sqrt(3) * 400
    need = c["breaker_factor"] * inv_w / volt
    rating = next(r for r in STD if r >= need)
    family = AC_1P if phase == "single" else AC_3P
    ac = next((family[r] for r in sorted(family) if r >= rating and family[r]), None)
    if not ac:
        return Sizing(False, reasons=reasons + [f"No AC breaker of {rating} A in the catalogue for this inverter."])
    strings = 1 if n <= 12 else 2
    lines = {pv: n, inv: 1, "BRK-DC-16": strings, ac: 1, "CAB-MC4-M": 2 * strings, "CAB-MC4-F": 2 * strings, "TIE-CAB": 1,
             "BOX-BRK": 2, "BOX-INV": 1, "BAL-25": n, "CAB-EARTH-6": 1, "RAIL-2M": math.ceil(n / 2),
             "RAIL-1M": math.ceil(1.5 * n), "CLAMP-AL": math.ceil(n / 2)}
    production = kwp * c["specific_yield"]
    reasons += [
        f"{n} × {pv} ({pw} W) = {kwp:.2f} kWp; roof allows up to {math.floor(area / PANELS[pv][1])} panels of this type.",
        f"{inv} ({inv_w / 1000:.1f} kW, {phase}-phase): DC/AC ratio {kwp * 1000 / inv_w:.2f}, inside {c['dc_ac_min']}–{c['dc_ac_max']}.",
        f"AC breaker {ac}: {need:.1f} A needed ({'230 V' if phase == 'single' else '3 × 400 V'}), smallest standard {rating} A.",
        f"Expected production {f'{production:,.0f}'.replace(',', ' ')} kWh/year, {min(100, production / yearly * 100):.0f}% of the need.",
    ]
    return Sizing(True, lines, round(kwp, 2), round(target, 2), round(yearly), round(production), round(min(100, production / yearly * 100)), reasons)
