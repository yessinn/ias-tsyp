"""Seed data (knowledge base) for the PV project-card prototype.

ALL VALUES ARE FAKE. Brands and towns are real. Names are random mixes of common Tunisian
names. Any match with a real person is a coincidence. Plates, prices, stock and dates are invented.
Run: python3 generate_seed_data.py   (same output every time: seed 42)
"""
import csv, datetime as dt, math, os, random

OUT = os.path.dirname(os.path.abspath(__file__))
rng = random.Random(42)


def write(name, header, rows):
    with open(os.path.join(OUT, name), "w", newline="", encoding="utf-8") as f:
        wr = csv.writer(f)
        wr.writerow(header)
        wr.writerows(rows)


def hav(a, b):
    r = 6371.0
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dp, dl = p2 - p1, math.radians(b[1] - a[1])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


# ---------- warehouses ----------
W1 = (34.7569, 10.7150)
W2 = (34.7391, 10.7589)
write("warehouses.csv",
      ["warehouse_id", "name", "type", "town", "lat", "lon", "card_color", "manager_id", "led_slots"],
      [["W1", "Entrepot lourd", "heavy: panels, stones, aluminium", "Sfax", W1[0], W1[1], "blue", "E02", 30],
       ["W2", "Petit entrepot", "light: cables, breakers, boxes, inverters", "Sfax", W2[0], W2[1], "orange", "E03", 40]])

# ---------- employees ----------
emp = [
    ["E01", "Mohamed Amine Trabelsi", "Project manager", "Management", 0, "B", 0, "Sfax", "2019-03-04"],
    ["E02", "Sirine Ben Salah", "Stock manager W1", "Stock", 0, "", 0, "Sfax", "2021-09-13"],
    ["E03", "Yassine Jebali", "Stock manager W2", "Stock", 0, "", 0, "Sfax", "2022-01-10"],
    ["E04", "Rim Chaabane", "Purchasing", "Purchasing", 0, "", 0, "Sfax", "2020-06-01"],
    ["E05", "Walid Zouari", "Sales", "Commercial", 0, "B", 0, "Sfax", "2020-11-16"],
    ["E06", "Imen Kammoun", "HR", "HR", 0, "", 0, "Sfax", "2018-02-05"],
    ["E07", "Hichem Karray", "Driver and installer", "Field", 1, "B,C", 0, "Sfax", "2019-10-07"],
    ["E08", "Khaled Ayadi", "Installer", "Field", 0, "B", 1, "Sfax", "2020-02-17"],
    ["E09", "Skander Mezghani", "Driver and installer", "Field", 1, "B,C", 0, "Mahres", "2021-04-05"],
    ["E10", "Nour Hammami", "Installer", "Field", 0, "", 0, "Sfax", "2023-01-09"],
    ["E11", "Firas Bouaziz", "Installer", "Field", 0, "B", 0, "Jebeniana", "2022-07-18"],
    ["E12", "Oussema Gharbi", "Driver and installer", "Field", 1, "B,C", 0, "Sfax", "2022-03-21"],
    ["E13", "Marwa Sellami", "Installer", "Field", 0, "B", 1, "Sfax", "2021-12-06"],
    ["E14", "Rached Masmoudi", "Installer", "Field", 0, "", 0, "Agareb", "2023-05-02"],
    ["E15", "Ahmed Mejri", "Driver and installer", "Field", 1, "B", 0, "Sfax", "2024-02-12"],
]
for e in emp:
    e.append(rng.randint(68, 92))
    e.append("active")
write("employees.csv",
      ["employee_id", "name", "role", "team", "is_driver", "licence", "electrician_certified",
       "home_town", "hire_date", "performance_score_start", "status"], emp)

write("employee_unavailability.csv",
      ["employee_id", "date_from", "date_to", "reason"],
      [["E08", "2026-12-07", "2026-12-09", "leave"],
       ["E13", "2026-12-02", "2026-12-03", "sick"],
       ["E11", "2026-12-14", "2026-12-14", "training"],
       ["E09", "2026-12-21", "2026-12-24", "leave"],
       ["E12", "2026-12-17", "2026-12-17", "leave"]])

# ---------- vehicles ----------
def plate():
    return "%d TUN %d" % (rng.randint(100, 239), rng.randint(1000, 9999))

veh = [
    ["V01", "Isuzu", "D-Max", "pickup", plate(), 2, 1000, 9.5, "GPS-V01", "available"],
    ["V02", "Isuzu", "D-Max", "pickup", plate(), 2, 1000, 9.5, "GPS-V02", "available"],
    ["V03", "Volkswagen", "Caddy Cargo", "van", plate(), 3, 650, 7.5, "GPS-V03", "available"],
    ["V04", "Mitsubishi Fuso", "Canter", "truck", plate(), 5, 3000, 14.0, "GPS-V04", "available"],
]
write("vehicles.csv",
      ["vehicle_id", "brand", "model", "type", "plate_fake", "max_persons", "max_payload_kg",
       "fuel_l_per_100km", "gps_device", "status"], veh)
write("vehicle_unavailability.csv",
      ["vehicle_id", "date_from", "date_to", "reason"],
      [["V03", "2026-12-10", "2026-12-11", "breakdown"],
       ["V02", "2026-12-16", "2026-12-16", "oil service"]])

# ---------- suppliers ----------
sup = [
    ["S01", "Solaris Maghreb Distribution (fictional)", "panels, inverters", 7, 8.5],
    ["S02", "ElectroPlus Sfax (fictional)", "breakers, boxes", 3, 9.0],
    ["S03", "Cables et Fils du Sud (fictional)", "cables, ties", 3, 8.0],
    ["S04", "Alu Profiles Tunisie (fictional)", "rails, clamps", 5, 7.5],
    ["S05", "Beton Prefa Gremda (fictional)", "concrete stones", 2, 9.5],
]
write("suppliers.csv", ["supplier_id", "name", "supplies", "lead_time_days", "quality_score_10"], sup)
lead = {s[0]: s[3] for s in sup}

# ---------- items (catalog + stock) ----------
# sku, name, brand, category, wh, unit, stock, min, cost_tnd, weight_kg, supplier
items = [
    ["PV-450", "PV panel 450 W", "JinkoSolar Tiger Neo", "panel", "W1", "pcs", 120, 40, 330, 23.0, "S01"],
    ["PV-550", "PV panel 550 W", "JA Solar", "panel", "W1", "pcs", 46, 20, 400, 28.0, "S01"],
    ["BAL-25", "Concrete ballast stone 25 kg", "local", "structure", "W1", "pcs", 300, 80, 9, 25.0, "S05"],
    ["RAIL-2M", "Aluminium rail 2 m", "local", "structure", "W1", "pcs", 100, 30, 38, 1.6, "S04"],
    ["RAIL-1M", "Aluminium rail 1 m", "local", "structure", "W1", "pcs", 300, 80, 20, 0.8, "S04"],
    ["CLAMP-AL", "Aluminium clamp", "local", "structure", "W1", "pcs", 400, 100, 3.5, 0.1, "S04"],
    ["INV-3.6", "Inverter 1-phase 3.6 kW", "SolaX X1-Boost 3.6K", "inverter", "W2", "pcs", 15, 5, 1900, 17.0, "S01"],
    ["INV-5.0", "Inverter 1-phase 5 kW", "SolaX X1-Boost 5.0K", "inverter", "W2", "pcs", 8, 3, 2500, 19.0, "S01"],
    ["BRK-DC-16", "DC breaker 2P 16 A 1000 V", "Schneider Electric", "breaker", "W2", "pcs", 80, 25, 85, 0.3, "S02"],
    ["BRK-AC-20", "AC breaker 2P 20 A curve C", "Legrand", "breaker", "W2", "pcs", 80, 25, 28, 0.2, "S02"],
    ["BRK-AC-32", "AC breaker 2P 32 A curve C", "Legrand", "breaker", "W2", "pcs", 40, 15, 35, 0.2, "S02"],
    ["BOX-BRK", "Breaker box IP65", "Legrand", "box", "W2", "pcs", 100, 30, 45, 1.5, "S02"],
    ["BOX-INV", "Inverter box IP65", "Legrand", "box", "W2", "pcs", 50, 15, 70, 2.5, "S02"],
    ["CAB-MC4-M", "Solar cable 4 mm2 male MC4", "Staubli connectors", "cable", "W2", "pcs", 200, 60, 14, 0.6, "S03"],
    ["CAB-MC4-F", "Solar cable 4 mm2 female MC4", "Staubli connectors", "cable", "W2", "pcs", 200, 60, 14, 0.6, "S03"],
    ["CAB-EARTH-6", "Earth cable 6 mm2 green-yellow, 10 m", "local", "cable", "W2", "coil", 60, 20, 22, 1.0, "S03"],
    ["TIE-CAB", "Cable ties, pack of 100", "local", "accessory", "W2", "pack", 150, 40, 6, 0.2, "S03"],
]
led = {"W1": 0, "W2": 0}
rows = []
for it in items:
    sku, name, brand, cat, wh, unit, stock, mn, cost, wt, sp = it
    led[wh] += 1
    slot = ("A1-%02d" if wh == "W1" else "B1-%02d") % led[wh]
    rows.append([sku, name, brand, cat, wh, slot, led[wh], unit, stock, mn, cost, wt, sp, lead[sp]])
write("items.csv",
      ["sku", "name", "brand", "category", "warehouse", "shelf_slot", "led_index", "unit", "stock_qty",
       "min_stock", "unit_cost_tnd", "weight_kg", "supplier_id", "lead_time_days"], rows)
wt_of = {r[0]: r[11] for r in rows}

# ---------- BOM templates ----------
bom = {
    "T3.6": [("PV-450", 8), ("INV-3.6", 1), ("BRK-DC-16", 1), ("BRK-AC-20", 1), ("CAB-MC4-M", 2),
             ("CAB-MC4-F", 2), ("TIE-CAB", 1), ("BOX-BRK", 2), ("BOX-INV", 1), ("BAL-25", 8),
             ("CAB-EARTH-6", 1), ("RAIL-2M", 4), ("RAIL-1M", 12), ("CLAMP-AL", 4)],
    "T5.5": [("PV-550", 10), ("INV-5.0", 1), ("BRK-DC-16", 1), ("BRK-AC-32", 1), ("CAB-MC4-M", 2),
             ("CAB-MC4-F", 2), ("TIE-CAB", 1), ("BOX-BRK", 2), ("BOX-INV", 1), ("BAL-25", 10),
             ("CAB-EARTH-6", 1), ("RAIL-2M", 5), ("RAIL-1M", 15), ("CLAMP-AL", 5)],
}
write("bom_templates.csv", ["template_id", "sku", "qty"],
      [[t, s, q] for t, lst in bom.items() for s, q in lst])
kwp = {"T3.6": 3.6, "T5.5": 5.5}
tw = {t: round(sum(wt_of[s] * q for s, q in lst), 1) for t, lst in bom.items()}

# ---------- clients and projects ----------
towns = {
    "Sfax": (34.7406, 10.7603), "Kerkennah": (34.7167, 11.1833), "Mahres": (34.5222, 10.4958),
    "Skhira": (34.3006, 10.0719), "Agareb": (34.7333, 10.5333), "Jebeniana": (35.0333, 10.9167),
    "Mahdia": (35.5047, 11.0622), "El Jem": (35.2964, 10.7068), "Gabes": (33.8815, 10.0982),
    "Sousse": (35.8256, 10.6084), "Kairouan": (35.6781, 10.0963), "Bizerte": (37.2744, 9.8739),
}
plan = (["Sfax"] * 6 + ["Agareb"] * 2 + ["Jebeniana"] * 2 + ["Mahres"] * 2 + ["Kerkennah"] * 2 +
        ["Skhira", "Mahdia", "El Jem", "Gabes", "Sousse", "Bizerte"])
rng.shuffle(plan)
first = ["Mohamed", "Ahmed", "Ali", "Slim", "Anis", "Bilel", "Chokri", "Fathi", "Hatem", "Jalel",
         "Lotfi", "Mehdi", "Nabil", "Raouf", "Sami", "Tarek", "Wassim", "Zied", "Amel", "Basma",
         "Dorra", "Emna", "Ghada", "Hana", "Ines", "Khawla", "Lamia", "Mouna", "Olfa", "Sabrine"]
last = ["Ben Ammar", "Ben Youssef", "Bouzid", "Chebbi", "Dhouib", "Ferchichi", "Gargouri", "Hamdi",
        "Jlassi", "Kallel", "Landolsi", "Mkaouar", "Naceur", "Omrani", "Rekik", "Saidi", "Triki",
        "Zribi", "Abid", "Ellouze", "Fourati", "Haddar", "Khemakhem", "Makni", "Sallemi", "Turki"]
used = set()
clients, projects = [], []
days = [dt.date(2026, 12, d) for d in range(2, 31) if dt.date(2026, 12, d).weekday() < 5]
for i, town in enumerate(plan, start=1):
    while True:
        nm = "%s %s" % (rng.choice(first), rng.choice(last))
        if nm not in used:
            used.add(nm)
            break
    lat = round(towns[town][0] + rng.uniform(-0.03, 0.03), 5)
    lon = round(towns[town][1] + rng.uniform(-0.03, 0.03), 5)
    cid, pid = "C%04d" % i, "A%05d" % i
    tpl = "T5.5" if i % 4 == 0 else "T3.6"
    pay = rng.choice([50, 100])
    road = round(hav(W1, (lat, lon)) * 1.3, 1)
    value = int(kwp[tpl] * rng.randint(2400, 3000))
    clients.append([cid, nm, town, lat, lon, pay])
    projects.append([pid, cid, nm, town, lat, lon, tpl, kwp[tpl], rng.choice(days).isoformat(), pay,
                     rng.choice(["approved", "approved", "approved", "pending"]), road, tw[tpl],
                     rng.choice([6, 7, 8]), value, 0])
write("clients.csv", ["client_id", "client_name", "town", "lat", "lon", "payment_pct"], clients)
write("projects.csv",
      ["project_id", "client_id", "client_name", "town", "lat", "lon", "template_id", "kwp",
       "requested_date", "payment_pct", "steg_status", "est_road_km_from_W1", "est_load_weight_kg",
       "install_hours", "contract_value_tnd", "progress_pct"], projects)

# ---------- incidents (for the 'before vs after' simulation) ----------
write("incidents.csv",
      ["incident_id", "project_id", "date", "type", "baseline_cost_tnd_fake", "description"],
      [["I01", "A00003", "2026-12-04", "wrong breaker", 420, "DC breaker used where AC breaker was needed; return trip and rework"],
       ["I02", "A00008", "2026-12-09", "mismatch panel inverter", 2300, "550 W panels sent with a 3.6 kW inverter kit; inverter overloaded"],
       ["I03", "A00012", "2026-12-10", "vehicle breakdown", 650, "Caddy broken down; crew idle half a day; project delayed"],
       ["I04", "A00017", "2026-12-15", "missing part on site", 900, "Earth cable missing; long trip back to warehouse"]])

# ---------- rules ----------
write("rules.csv", ["rule_id", "area", "rule", "type"],
      [["R01", "stock", "Picking is valid only if the box QR code matches the lit slot", "hard"],
       ["R02", "stock", "Stock changes only after the stock manager approves the cart", "hard"],
       ["R03", "stock", "Boxes carry the project ID; stock managers never see client data", "hard"],
       ["R04", "compat", "Inverter power must fit panel total power (DC/AC ratio between 0.9 and 1.3)", "hard"],
       ["R05", "compat", "Breaker rating must match the inverter AC output current", "hard"],
       ["R06", "dispatch", "Vehicle payload must be above the load weight; seats above crew size", "hard"],
       ["R07", "dispatch", "A driver rests 24 hours between two trips", "hard"],
       ["R08", "dispatch", "Crew needs at least one electrician certified person", "hard"],
       ["R09", "dispatch", "Two projects in one trip only if the detour stays small", "soft"],
       ["R10", "ranking", "Rank by crew availability, distance, payment (100 percent first), stock", "soft"],
       ["R11", "gate", "STEG approval must be approved before the project is launched", "hard"]])

with open(os.path.join(OUT, "README.md"), "w", encoding="utf-8") as f:
    f.write("""# Knowledge base (seed data)

ALL VALUES ARE FAKE. Brands and towns are real. Names are random mixes of common Tunisian names.
Any match with a real person is a coincidence. Plates, prices, stock levels and dates are invented.
Regenerate with: python3 generate_seed_data.py (same result every time).

Assumptions to confirm with GPC: W2 (small) also holds inverters; the two breakers are 1 DC + 1 AC;
lead times; 4 aluminium clamps for 8 panels may be too few; weights and payloads are typical values.
""")
print("done")
