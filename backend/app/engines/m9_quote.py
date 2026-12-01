"""M9 quotation: prices the automatically sized kit and estimates savings and payback.

Equipment at catalogue cost + margin, labour per kWp, a fixed administrative fee (STEG file, reception,
metering), VAT. Three ways to pay: cash (deposit at signature), bank loan (the bank pays GPC), PROSOL Elec
(ANME subsidy deducted, deposit at signature). Every price is a constant on the admin page.
"""
from math import ceil


def quote(lines: dict[str, int], items: dict, kwp: float, production_kwh: float, c: dict) -> dict:
    margin = 1 + c["margin_pct"] / 100
    rows = []
    for sku, q in sorted(lines.items(), key=lambda kv: -items[kv[0]].unit_cost_tnd * kv[1]):
        it = items[sku]
        unit = round(it.unit_cost_tnd * margin, 1)
        rows.append({"sku": sku, "name": it.name, "qty": q, "unit_tnd": unit, "total_tnd": round(unit * q, 1)})
    equipment = round(sum(r["total_tnd"] for r in rows), 1)
    labour = round(kwp * c["labour_tnd_per_kwp"], 1)
    admin = round(c["admin_fees_tnd"], 1)
    total_ht = round(equipment + labour + admin, 1)
    vat = round(total_ht * c["vat_pct"] / 100, 1)
    total = round(total_ht + vat, 1)
    savings = round(production_kwh * c["tariff_tnd_kwh"], 1)
    subsidy = round(min(kwp * c["prosol_subsidy_tnd_per_kwp"], c["prosol_subsidy_cap_tnd"]), 1)

    def option(sub, deposit_pct):
        net = round(total - sub, 1)
        return {"subsidy_tnd": sub, "net_tnd": net, "deposit_pct": deposit_pct, "deposit_tnd": round(net * deposit_pct / 100, 1),
                "payback_years": round(net / savings, 1) if savings else None}

    return {
        "lines": rows, "equipment_tnd": equipment, "labour_tnd": labour, "admin_tnd": admin,
        "total_ht_tnd": total_ht, "vat_pct": c["vat_pct"], "vat_tnd": vat, "total_tnd": total,
        "kwp": kwp, "production_kwh": round(production_kwh), "tariff_tnd_kwh": c["tariff_tnd_kwh"], "savings_tnd_year": savings,
        "valid_days": int(c["quote_valid_days"]), "lifetime_savings_tnd": round(savings * 25),
        "options": {"cash": option(0, c["deposit_cash_pct"]), "bank": option(0, 100), "prosol": option(subsidy, c["deposit_prosol_pct"])},
        "reasons": [
            f"Equipment {equipment:,.0f} TND (catalogue cost + {c['margin_pct']:.0f}% margin), labour {kwp} kWp × {c['labour_tnd_per_kwp']:.0f} TND, "
            f"administrative file {admin:,.0f} TND.".replace(",", " "),
            f"Savings {savings:,.0f} TND/year = {production_kwh:,.0f} kWh × {c['tariff_tnd_kwh']} TND/kWh.".replace(",", " "),
            f"Payback about {ceil(total / savings) if savings else '—'} years without subsidy; the panels last about 25 years.",
        ],
    }
