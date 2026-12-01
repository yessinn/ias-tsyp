// Browser check: notifications arrive live (no reload), carry real times, open their content and become read.
const fs = require("fs"); const path = require("path"); const { chromium } = require("playwright");
const ACC = Object.fromEntries(fs.readFileSync(path.join(__dirname, "..", "data", "accounts.csv"), "utf8").trim().split(/\r?\n/).slice(1)
  .map((l) => l.split(",")).map(([id, , , email, password]) => [id, { email, password }]));
const BASE = process.env.BASE || "http://localhost:5173";
let n = 0; const ok = (c, w) => { n++; if (!c) { console.error(`✗ ${n}. ${w}`); process.exit(1); } console.log(`✓ ${n}. ${w}`); };
const seen = (l, t = 8000) => l.waitFor({ timeout: t }).then(() => true).catch(() => false);
(async () => {
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US" })).newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const t = (await (await page.request.post(`${BASE}/api/auth/login`, { data: ACC.E01 })).json()).token;
  await page.goto(BASE + "/login"); await page.evaluate((x) => sessionStorage.setItem("gpc.token", x), t);
  await page.goto(BASE + "/pm", { waitUntil: "networkidle" });
  const bell = page.getByRole("button", { name: /Notifications, \d+ unread/ });
  const unread = async () => +((await bell.getAttribute("aria-label")).match(/(\d+) unread/)[1]);
  const before = await unread();
  await page.waitForTimeout(1500); // live stream connected
  const who = `Live Client ${Date.now() % 100000}`;
  const r = await page.request.post(`${BASE}/api/public/requests`, { data: { name: who, phone: "+216 21 000 000", address: "Sfax", lat: 34.74, lon: 10.76 } });
  ok(r.ok(), "a client sends a request from the portal (another device)");
  ok(await seen(page.getByText(/New installation request R\d{4}/).first(), 6000), "the manager sees it at once, without reloading (live)");
  ok(await page.waitForFunction((b0) => { const el = document.querySelector('[aria-label^="Notifications,"]');
    return el && +el.getAttribute("aria-label").match(/(\d+) unread/)[1] === b0 + 1; }, before, { timeout: 6000 }).then(() => true).catch(() => false), "unread count goes up by one");
  await bell.click();
  const item = page.locator("li button").filter({ hasText: /New installation request/ }).first();
  const when = await item.locator("time").getAttribute("datetime");
  ok(Math.abs(Date.now() - new Date(when + (when.endsWith("Z") ? "" : "Z")).getTime()) < 5 * 60 * 1000 || Math.abs(Date.now() - new Date(when).getTime()) < 5 * 60 * 1000,
    "the notification carries its real time");
  await item.click();
  await page.waitForURL(/\/pm\/requests\?open=R\d{4}/);
  ok(await seen(page.getByText(who).last()), "clicking opens the request itself");
  ok(await page.waitForFunction((b0) => { const el = document.querySelector('[aria-label^="Notifications,"]');
    return el && +el.getAttribute("aria-label").match(/(\d+) unread/)[1] === b0; }, before, { timeout: 6000 }).then(() => true).catch(() => false), "and marks it as read");
  ok(errors.length === 0, "no JavaScript errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await b.close();
})();
