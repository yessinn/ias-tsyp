// Browser end-to-end test (Playwright): the full project life cycle through the real screens.
// Usage: make e2e   (servers running on :5173 / :8000 and a fresh database: make reset)
// Exits with code 1 on the first failed check.
const { chromium } = require("playwright");
const zlib = require("zlib");

const BASE = process.env.BASE || "http://localhost:5173";
const fs = require("fs");
const path = require("path");
// Staff accounts written by the database reset (data/accounts.csv, git-ignored).
const ACC = Object.fromEntries(fs.readFileSync(path.join(__dirname, "..", "data", "accounts.csv"), "utf8").trim().split(/\r?\n/).slice(1)
  .map((l) => l.split(",")).map(([id, , , email, password]) => [id, { email, password }]));
let step = 0;
const seen = (loc) => loc.waitFor({ timeout: 6000 }).then(() => true).catch(() => false);
const ok = (cond, what) => { step++; if (!cond) { console.error(`✗ ${step}. ${what}`); process.exit(1); } console.log(`✓ ${step}. ${what}`); };

function png() {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(40, 0); ihdr.writeUInt32BE(30, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(Buffer.alloc(30 * 121, 128))), chunk("IEND", Buffer.alloc(0))]);
}

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const api = async (method, url, token, data) => {
    const r = await page.request.fetch(`${BASE}/api${url}`, { method, data, headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!r.ok()) throw new Error(`${method} ${url} ${r.status()} ${await r.text()}`);
    return r.json();
  };
  const tokenFor = async (id) => (await api("POST", "/auth/login", null, ACC[id])).token;
  const signIn = async (id, password = ACC[id].password) => {
    await page.goto(BASE + "/login", { waitUntil: "networkidle" });
    await page.locator("#email").fill(ACC[id].email);
    await page.locator("#pw").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
  };
  const as = async (id, url) => {
    const t = await tokenFor(id);
    await page.evaluate((tok) => sessionStorage.setItem("gpc.token", tok), t);
    await page.goto(BASE + url, { waitUntil: "networkidle" });
    return t;
  };

  // 1. Login
  await signIn("E01", "wrong-password");
  const refused = await page.getByText("Wrong email or password.").waitFor({ timeout: 5000 }).then(() => true).catch(() => false);
  ok(refused, "wrong password is refused with a clear message");
  await page.locator("#pw").fill(ACC.E01.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/pm");
  ok(await seen(page.getByRole("heading", { name: "Dashboard" })), "manager signs in and lands on the dashboard");

  // 2. A client phones: the manager registers the request; it follows the request flow to a project
  await page.getByRole("button", { name: "New request" }).click();
  await page.locator("#nn").fill("E2E Client Sakiet");
  await page.locator("#np").fill("+216 22 333 444");
  await page.locator("#na").fill("Route de Tunis km 9, Sakiet Ezzit");
  const map = page.locator(".leaflet-container").last(); const mb = await map.boundingBox();
  await page.mouse.click(mb.x + mb.width / 2 + 8, mb.y + mb.height / 2 - 6);
  await page.getByRole("button", { name: "Register request" }).click();
  const code = (await page.locator("p.mono.text-2xl").innerText()).trim();
  ok(/^[A-Z0-9]{10}$/.test(code), `phone request registered, tracking code ${code}`);
  const pm = await tokenFor("E01");
  const rq = (await api("GET", "/requests", pm)).find((x) => x.tracking_code === code);
  const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10) + "T09:30:00";
  await api("POST", `/requests/${rq.request_id}/accept`, pm, { engineer_id: "E16", visit_at: tomorrow });
  await api("POST", `/visits/${rq.request_id}/submit`, await tokenFor("E16"), { info: {
    consumption: { monthly_kwh: [380, 350, 330, 360, 420, 560, 680, 700, 520, 400, 360, 380], increase_pct: 0 },
    property: { address: "Sakiet Ezzit", roof_type: "concrete", length_m: 10, width_m: 8, age_years: 6, condition: "good", shading: "none" },
    electrical: { phase: "single", main_breaker_a: 32 }, preferences: { system: "grid", inverter_location: "Garage" },
    documents: { ownership: true, cin: true, steg: true } } });
  const sent = await api("POST", `/requests/${rq.request_id}/approve`, await tokenFor("E18"));
  ok(sent.status === "QUOTE_SENT" && sent.total_tnd > 0, `kit sized and approved; quotation ${Math.round(sent.total_tnd)} TND sent to the client`);
  await page.goto(`${BASE}/track/${code}`, { waitUntil: "networkidle" });
  await page.getByText("Cash", { exact: true }).click();
  await page.locator("#sig").fill("E2E Client Sakiet");
  await page.getByRole("checkbox", { name: /I accept this quotation/ }).check();
  await page.getByRole("button", { name: "Accept and sign" }).click();
  ok(await seen(page.getByText("Your contract")), "client accepts and signs the quotation in the portal");
  const pid = (await api("GET", `/public/requests/${code}`)).project_id;
  ok(/^A\d{5}$/.test(pid), `project ${pid} created from the signed quotation`);
  await as("E01", `/pm/projects/${pid}`);
  for (const step of ["File submitted to STEG", "STEG approval received"]) {
    await page.getByRole("button", { name: `Record: ${step}` }).click();
    await page.waitForTimeout(700);
  }
  ok((await api("GET", `/projects/${pid}`, pm)).steg_status === "approved", "STEG file submitted and approved (R11 cleared)");
  await page.goto(`${BASE}/pm/projects/${pid}`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Propose launch date" }).first().click();
  await page.getByRole("button", { name: "Propose date", exact: true }).click();
  await page.waitForTimeout(800);
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "Accept", exact: true }).click();
  ok(await seen(page.getByText(/client has not accepted the proposed date/)), "the manager cannot accept before the client agrees on the date");
  await page.keyboard.press("Escape");
  await api("POST", `/public/requests/${code}/date`, null, { accept: true });
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Accept", exact: true }).click();
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: "Send to warehouses" }).click();
  await page.waitForTimeout(800);
  const det1 = await api("GET", `/projects/${pid}`, await tokenFor("E01"));
  ok(det1.state === "STOCK_REQUESTED" && det1.carts.length === 2, "accepted and sent: two carts created");

  // 3. Warehouse 2: privacy, wrong pick, right pick
  await as("E03", "/warehouse");
  const body = await page.content();
  ok(!body.includes("E2E Client Sakiet"), "warehouse screen never shows the client name");
  await page.getByRole("button", { name: new RegExp(pid) }).first().click();
  await page.getByRole("button", { name: /BRK-AC-20/ }).click();
  await page.getByRole("button", { name: "Enter code" }).click();
  await page.getByRole("button", { name: /SKU\|BRK-AC-32/ }).click();
  await page.waitForTimeout(500);
  ok(await seen(page.getByText(/Wrong item/).first()), "look-alike breaker is rejected on screen");
  const stockAfterWrong = (await api("GET", "/warehouse/items", await tokenFor("E03"))).find((i) => i.sku === "BRK-AC-20").stock_qty;
  await page.getByRole("button", { name: /BRK-AC-20/ }).click();
  await page.getByRole("button", { name: "Enter code" }).click();
  await page.getByRole("button", { name: /SKU\|BRK-AC-20/ }).click();
  await page.waitForTimeout(500);
  ok(await seen(page.getByText(/Match: BRK-AC-20/)), "right breaker is accepted");
  const finish = async (emp) => {
    const t = await tokenFor(emp);
    const cart = (await api("GET", "/warehouse/queue", t)).open.find((c) => c.project_id === pid);
    for (const ln of cart.lines.filter((l) => l.qty_picked < l.qty_needed)) {
      await api("POST", `/warehouse/carts/${cart.cart_id}/light`, t, { line_id: ln.id });
      await api("POST", `/warehouse/carts/${cart.cart_id}/scan`, t, { line_id: ln.id, qr: `SKU|${ln.sku}`, qty: ln.qty_needed - ln.qty_picked, direction: "retrieve" });
    }
    return cart;
  };
  await finish("E03");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: new RegExp(pid) }).first().click();
  await page.getByRole("button", { name: "Approve cart" }).click();
  await page.getByRole("button", { name: "Approve and update stock" }).click();
  await page.waitForTimeout(800);
  const stockAfterApprove = (await api("GET", "/warehouse/items", await tokenFor("E03"))).find((i) => i.sku === "BRK-AC-20").stock_qty;
  ok(stockAfterApprove === stockAfterWrong - 1, "stock changes only on approval (−1 BRK-AC-20)");
  const c1 = await finish("E02");
  await api("POST", `/warehouse/carts/${c1.cart_id}/approve`, await tokenFor("E02"));

  // 4. Dispatch
  const det2 = await api("GET", `/projects/${pid}`, await tokenFor("E01"));
  ok(det2.state === "MERGED" && det2.progress_pct === 55 && det2.box_color, "carts merged at 55% with a box colour");
  await as("E01", `/pm/dispatch?day=${det2.launch_date}`);
  await page.getByRole("button", { name: /^Plan / }).click();
  await page.waitForTimeout(2500);
  await page.getByRole("button", { name: "Approve trip" }).first().click();
  await page.waitForTimeout(1200);
  const det3 = await api("GET", `/projects/${pid}`, await tokenFor("E01"));
  ok(det3.state === "DISPATCH_APPROVED", "trip planned and approved (70%)");

  // 5. Crew phone
  const trip = det3.dispatches.find((d) => d.status === "approved");
  const driver = trip.crew.find((c) => c.is_driver).employee_id;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => localStorage.setItem("gpc.consent.seen", "1"));
  const crewT = await as(driver, "/crew");
  await api("POST", "/crew/consent", crewT, { gps: true });
  await page.reload({ waitUntil: "networkidle" });
  const tab = page.getByRole("button", { name: new RegExp(pid) });
  if (await tab.count()) await tab.first().click();
  for (const ref of [...trip.crew.map((c) => c.employee_id), trip.vehicle_id, pid]) {
    await page.getByRole("button", { name: new RegExp(`^${ref}$`) }).click();
    await page.waitForTimeout(300);
  }
  await page.waitForTimeout(600);
  ok(await seen(page.getByRole("button", { name: "Record departure" })), "gate check passes: crew, truck and kit tags");
  await page.getByRole("button", { name: "Record departure" }).click();
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "I have arrived" }).click();
  await page.waitForTimeout(800);
  await page.locator("input[type=file]").setInputFiles({ name: "before.png", mimeType: "image/png", buffer: png() });
  await page.waitForTimeout(800);
  await page.locator("#rcv").fill("E2E Client Sakiet");
  await page.getByRole("button", { name: "Confirm delivery" }).click();
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: "Start install timer" }).click();
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: /Stop timer/ }).click();
  await page.waitForTimeout(600);
  await page.locator("input[type=file]").setInputFiles({ name: "after.png", mimeType: "image/png", buffer: png() });
  await page.waitForTimeout(800);
  await page.locator("#tdc").fill("380"); await page.locator("#tins").fill("0.4"); await page.locator("#tea").fill("12");
  for (const c of ["DC polarity correct", "Frames and rails earthed", "Warning labels fixed", "Inverter running on the grid"]) await page.getByLabel(c).check();
  await page.getByRole("button", { name: "Save test report" }).click();
  ok(await seen(page.getByText(/Insulation 0.4 MΩ below 1 MΩ/)), "bad insulation is refused: the crew cannot leave");
  await page.locator("#tins").fill("25");
  for (const c of ["DC polarity correct", "Frames and rails earthed", "Warning labels fixed", "Inverter running on the grid"]) await page.getByLabel(c).check();
  await page.getByRole("button", { name: "Save test report" }).click();
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: "Back at the warehouse" }).click();
  await page.waitForTimeout(800);
  ok(await seen(page.getByText(/Mission complete/)), "crew completes the mission on the phone (95%)");

  // 6. Close
  await page.setViewportSize({ width: 1440, height: 900 });
  await as("E01", `/pm/projects/${pid}`);
  for (const step of ["STEG reception requested", "STEG reception passed", "Bidirectional meter installed"]) {
    await page.getByRole("button", { name: `Record: ${step}` }).click();
    await page.waitForTimeout(700);
  }
  for (const x of await api("GET", `/finance/payments?project_id=${pid}&status=pending`, await tokenFor("E01")))
    await api("POST", `/finance/payments/${x.id}/validate`, await tokenFor("E21"));  // deposit paid at signature
  const left = (await api("GET", "/finance/balances", await tokenFor("E01"))).find((x) => x.project_id === pid).outstanding_tnd;
  await page.reload({ waitUntil: "networkidle" });
  await page.getByLabel("Amount (TND)").fill(String(left));
  await page.getByRole("button", { name: "Record (finance validates)" }).click();
  await page.waitForTimeout(800);
  const bal = (await api("GET", `/finance/payments?project_id=${pid}&status=pending`, await tokenFor("E01")))[0];
  await api("POST", `/finance/payments/${bal.id}/validate`, await tokenFor("E21"));
  ok((await api("GET", `/projects/${pid}`, await tokenFor("E01"))).payment_pct === 100, "balance recorded by the manager, validated by finance: 100% paid");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Final check and payment" }).click();
  await page.getByRole("button", { name: "Close project" }).click();
  await page.waitForTimeout(1000);
  const det4 = await api("GET", `/projects/${pid}`, await tokenFor("E01"));
  ok(det4.state === "AFTER_SALES" && det4.progress_pct === 100, "final check: 100%, project in after-sales");
  ok(errors.length === 0, `no JavaScript errors in the browser${errors.length ? ": " + errors.join(" | ") : ""}`);

  await browser.close();
  console.log(`\nAll ${step} checks passed for ${pid}.`);
})().catch((e) => { console.error("✗ e2e crashed:", e.message.split("\n")[0]); process.exit(1); });
