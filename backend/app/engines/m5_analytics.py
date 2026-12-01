"""M5 Analytics: most-consumed items and supplier ranking. Transparent formulas.

Supplier score (0..1) = 0.5 x quality/10 + 0.3 x on-time rate + 0.2 x (1 - lead_days / 14)
"""
from dataclasses import dataclass


@dataclass
class SupplierScore:
    supplier_id: str
    name: str
    score: float
    quality: float
    on_time_rate: float
    lead_days: int
    orders: int
    late: int
    avg_delay_days: float
    parts: dict


def supplier_ranking(suppliers, orders) -> list[SupplierScore]:
    out = []
    for sp in suppliers:
        mine = [o for o in orders if o.supplier_id == sp.supplier_id and o.received_on]
        delays = [(o.received_on - o.expected_on).days for o in mine]
        late = [x for x in delays if x > 0]
        on_time = 1 - len(late) / len(mine) if mine else 1.0
        parts = {"quality": round(0.5 * sp.quality_score_10 / 10, 3), "on_time": round(0.3 * on_time, 3),
                 "lead_time": round(0.2 * max(0.0, 1 - sp.lead_time_days / 14), 3)}
        out.append(SupplierScore(sp.supplier_id, sp.name, round(sum(parts.values()), 3), sp.quality_score_10,
                                 round(on_time, 2), sp.lead_time_days, len(mine), len(late),
                                 round(sum(late) / len(late), 1) if late else 0.0, parts))
    return sorted(out, key=lambda x: -x.score)


def most_consumed(movements, items, top: int = 8) -> list[dict]:
    qty: dict[str, int] = {}
    for mv in movements:
        if mv.qty < 0:
            qty[mv.sku] = qty.get(mv.sku, 0) - mv.qty
    rows = [{"sku": k, "name": items[k].name, "qty": v, "unit": items[k].unit,
             "value_tnd": round(v * items[k].unit_cost_tnd)} for k, v in qty.items()]
    return sorted(rows, key=lambda r: -r["value_tnd"])[:top]
