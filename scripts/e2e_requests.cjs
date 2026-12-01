// Browser check of the request flow: client request -> manager accepts -> engineer survey -> technical manager approves.
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
// Staff accounts written by the database reset (data/accounts.csv, git-ignored).
const ACC = Object.fromEntries(fs.readFileSync(path.join(__dirname, "..", "data", "accounts.csv"), "utf8").trim().split(/\r?\n/).slice(1)
  .map((l) => l.split(",")).map(([id, , , email, password]) => [id, { email, password }]));
const BASE = process.env.BASE || "http://localhost:5173";
let n = 0; const ok = (c, w) => { n++; if (!c) { console.error(`✗ ${n}. ${w}`); process.exit(1); } console.log(`✓ ${n}. ${w}`); };
const seen = (l) => l.waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
const WHO = `Nour Test ${Date.now() % 100000}`;
(async () => {
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const as = async (id, url) => {
    const t = (await (await page.request.post(`${BASE}/api/auth/login`, { data: ACC[id] })).json()).token;
    await page.goto(BASE + "/login"); await page.evaluate((x) => sessionStorage.setItem("gpc.token", x), t);
    await page.goto(BASE + url, { waitUntil: "networkidle" });
  };
  // 1. client
  const r = await page.request.post(`${BASE}/api/public/requests`, { data: { name: WHO, phone: "+216 20 111 222", address: "Route El Ain km 5, Sfax", lat: 34.77, lon: 10.70 } });
  const code = (await r.json()).tracking_code;
  await page.goto(`${BASE}/track/${code}`, { waitUntil: "networkidle" });
  ok(await seen(page.getByText("15%")), `client tracks ${code} at 15%`);
  // 2. manager
  await as("E01", "/pm/requests");
  await page.getByText(WHO).click();
  await page.getByRole("button", { name: "Accept and plan the visit" }).click();
  ok(await seen(page.getByText(/Visit planned for/)), "manager accepts and plans the engineer visit");
  // 3. engineer
  await as("E16", "/visits");
  await page.getByRole("button", { name: new RegExp(WHO) }).click();
  const months = [400, 380, 360, 420, 520, 700, 820, 860, 640, 450, 390, 410];
  for (let k = 0; k < 12; k++) await page.getByLabel(`Month ${k + 1} kWh`).fill(String(months[k]));
  await page.getByLabel("Length (m)").fill("12"); await page.getByLabel("Width (m)").fill("9"); await page.getByLabel("Age (years)").fill("8");
  await page.getByLabel("Main breaker (A)").fill("32"); await page.getByLabel("Inverter location").fill("Garage wall");
  for (const l of ["Ownership or landlord authorisation", "National ID", "STEG / ANME / PROSOL documents"]) await page.getByLabel(l).check();
  await page.getByRole("button", { name: "Send survey" }).click();
  ok(await seen(page.getByText(/Survey sent: .* kWp proposed/)), "engineer sends the survey; kit sized automatically");
  // 4. technical manager
  await as("E18", "/reviews");
  await page.getByText(WHO).click();
  await page.getByRole("button", { name: "Approve kit and send the quotation" }).click();
  ok(await seen(page.getByText(/quotation sent to the client/)), "technical manager approves; quotation sent");
  // 5. client: quotation, PROSOL, signature
  await page.goto(`${BASE}/track/${code}`, { waitUntil: "networkidle" });
  ok(await seen(page.getByText("Your quotation", { exact: true })), "client sees the quotation with savings and payback");
  await page.locator("#sig").fill("someone else");
  await page.getByRole("checkbox", { name: /I accept this quotation/ }).check();
  await page.getByRole("button", { name: "Accept and sign" }).click();
  ok(await seen(page.getByText(/exactly as on the request/)), "signature must match the client's name");
  await page.locator("#sig").fill(WHO);
  await page.getByRole("button", { name: "Accept and sign" }).click();
  ok(await seen(page.getByText("Your contract")) && await seen(page.getByText(/preparing your STEG file/).first()), "signed: project created, STEG file shown to the client");
  ok(errors.length === 0, "no JavaScript errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await b.close();
})();
