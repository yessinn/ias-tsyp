"""M1 Compatibility engine (rules R04, R05 + BOM check). Pure function: no database access.

Checks, each returning ok + a human reason:
  1. DC/AC ratio = total panel W / inverter W, must be within [dc_ac_min, dc_ac_max]   (R04)
  2. AC breaker rating >= breaker_factor x inverter W / grid_voltage, and it must be the smallest
     standard rating that satisfies it (an oversized breaker does not protect the cable)  (R05)
  3. One DC breaker and one AC breaker present (look-alike parts)
  4. Kit vs BOM template: nothing missing, no unexpected item, quantities equal
Run at card creation / acceptance, at cart approval and at departure.
"""
import re
from dataclasses import dataclass, field

STANDARD_AC_RATINGS = [10, 16, 20, 25, 32, 40, 50, 63]


@dataclass
class Check:
    code: str
    ok: bool
    message: str
    rule: str = ""


@dataclass
class Result:
    ok: bool
    checks: list[Check] = field(default_factory=list)

    @property
    def reasons(self) -> list[str]:
        return [c.message for c in self.checks if not c.ok]

    def as_dict(self):
        return {"ok": self.ok, "checks": [c.__dict__ for c in self.checks], "reasons": self.reasons}


def breaker_amps(sku: str) -> int | None:
    mt = re.search(r"-(\d+)$", sku)
    return int(mt.group(1)) if mt else None


def check_kit(lines: dict[str, int], items: dict, template: dict[str, int] | None, c: dict[str, float]) -> Result:
    """lines: {sku: qty}; items: {sku: obj with .category, .rated_w, .name}; template: {sku: qty} or None."""
    checks: list[Check] = []
    panels = [(s, q) for s, q in lines.items() if q > 0 and items[s].category == "panel"]
    invs = [(s, q) for s, q in lines.items() if q > 0 and items[s].category == "inverter"]
    panel_w = sum((items[s].rated_w or 0) * q for s, q in panels)
    inv_w = sum((items[s].rated_w or 0) * q for s, q in invs)

    # 1. DC/AC ratio (R04)
    if not panels or not invs:
        checks.append(Check("dc_ac", False, "Kit needs panels and one inverter to check the DC/AC ratio.", "R04"))
    else:
        ratio = panel_w / inv_w
        ok = c["dc_ac_min"] <= ratio <= c["dc_ac_max"]
        desc = f"{panel_w / 1000:.2f} kW panels / {inv_w / 1000:.1f} kW inverter = {ratio:.2f}"
        if ok:
            msg = f"DC/AC ratio {desc}, inside {c['dc_ac_min']}–{c['dc_ac_max']}."
        elif ratio > c["dc_ac_max"]:
            msg = (f"DC/AC ratio {desc}, above {c['dc_ac_max']}: panels too strong for the inverter, "
                   f"it would overload. Use a bigger inverter or fewer panels.")
        else:
            msg = f"DC/AC ratio {desc}, below {c['dc_ac_min']}: inverter oversized. Use a smaller inverter."
        checks.append(Check("dc_ac", ok, msg, "R04"))

    # 2 + 3. Breakers (R05)
    ac = [s for s in lines if lines[s] > 0 and s.startswith("BRK-AC")]
    dc = [s for s in lines if lines[s] > 0 and s.startswith("BRK-DC")]
    checks.append(Check("dc_breaker", len(dc) == 1,
                        "One DC breaker present." if len(dc) == 1 else
                        f"Kit needs exactly one DC breaker, found {len(dc)}.", "R05"))
    if len(ac) != 1:
        checks.append(Check("ac_breaker", False, f"Kit needs exactly one AC breaker, found {len(ac)}.", "R05"))
    elif inv_w:
        three = any(s.startswith("INV-T") for s, _ in invs)  # three-phase inverter: 3 x 400 V, 4-pole breaker
        need = c["breaker_factor"] * inv_w / (1.732 * 400 if three else c["grid_voltage"])
        if three != ac[0].startswith("BRK-AC4"):
            checks.append(Check("ac_breaker", False, f"{'Three' if three else 'Single'}-phase inverter needs a "
                                f"{'4-pole' if three else '2-pole'} AC breaker, found {ac[0]}.", "R05"))
            return Result(ok=False, checks=checks)
        fam = "BRK-AC4-" if three else "BRK-AC-"
        right = next((r for r in STANDARD_AC_RATINGS if r >= need), None)
        amps = breaker_amps(ac[0]) or 0
        if amps == right:
            checks.append(Check("ac_breaker", True, f"AC breaker {amps} A matches the inverter "
                                f"({need:.1f} A needed, smallest standard rating {right} A).", "R05"))
        elif amps < need:
            checks.append(Check("ac_breaker", False, f"AC breaker {amps} A is too small: the inverter needs "
                                f"{need:.1f} A. Use {fam}{right}.", "R05"))
        else:
            checks.append(Check("ac_breaker", False, f"AC breaker {amps} A is oversized for a {inv_w / 1000:.1f} kW "
                                f"inverter and would not protect the cable. Use {fam}{right}.", "R05"))

    # 4. BOM template
    if template is not None:
        missing = [f"{s} x{q}" for s, q in template.items() if lines.get(s, 0) == 0]
        extra = [s for s, q in lines.items() if q > 0 and s not in template]
        diff = [f"{s} {lines[s]} instead of {q}" for s, q in template.items() if 0 < lines.get(s, 0) != q]
        ok = not missing and not extra and not diff
        parts = []
        if missing:
            parts.append("missing " + ", ".join(missing))
        if extra:
            parts.append("not in the template: " + ", ".join(extra))
        if diff:
            parts.append("quantity " + ", ".join(diff))
        checks.append(Check("bom", ok, "Kit matches the BOM template." if ok else
                            "Kit differs from the BOM template: " + "; ".join(parts) + ".", "BOM"))

    return Result(ok=all(ch.ok for ch in checks), checks=checks)
