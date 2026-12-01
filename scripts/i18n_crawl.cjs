// Visits every screen in French and lists texts that have no French translation (dev server only).
// Usage: node scripts/i18n_crawl.cjs [out.json]
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const BASE = process.env.BASE || "http://localhost:5173";
const ACC = Object.fromEntries(fs.readFileSync(path.join(__dirname, "..", "data", "accounts.csv"), "utf8").trim().split(/\r?\n/).slice(1)
  .map((l) => l.split(",")).map(([id, , , email, password]) => [id, { email, password }]));
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => localStorage.setItem("gpc.lang", "fr"));
  const page = await ctx.newPage();
  const all = new Set(); const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const grab = async () => { await page.waitForTimeout(900); for (const s of await page.evaluate(() => [...(window.__i18n?.misses ?? [])])) all.add(s); };
  const go = async (url) => { await page.goto(BASE + url, { waitUntil: "networkidle" }).catch(() => {}); await grab(); };
  const click = async (loc) => { try { await loc.first().click({ timeout: 2500 }); await grab(); } catch {} };
  const esc = async () => { await page.keyboard.press("Escape"); await page.waitForTimeout(300); };
  const as = async (id) => {
    const r = await page.request.post(`${BASE}/api/auth/login`, { data: ACC[id] });
    const t = (await r.json()).token;
    await page.goto(BASE + "/login"); await page.evaluate((x) => sessionStorage.setItem("gpc.token", x), t);
  };
  await go("/login"); await page.locator("#email").fill("x@y.z"); await page.locator("#pw").fill("bad"); await click(page.getByRole("button", { name: /Sign in|Se connecter/ }));
  await go("/request"); await go("/track"); await go("/track/NOPE000000");
  for (const c of ["SFX7Q2M9KA", "THY9C3L5WD", "MDN2H7P4QE", "SKE5V1R8MF", "AGR3K6W2ZT", "QTE8P2L6XN"]) await go(`/track/${c}`);

  await as("E01");
  for (const u of ["/pm", "/pm/requests", "/pm/ranking", "/pm/dispatch", "/pm/map", "/pm/archive", "/pm/regions", "/account"]) {
    await go(u);
    for (const tab of await page.getByRole("tab").all()) { await tab.click().catch(() => {}); await grab(); }
  }
  await go("/pm"); await page.keyboard.press("Control+k"); await page.keyboard.type("A00"); await grab(); await esc();
  await click(page.getByRole("button", { name: /Notifications/i })); await esc();
  await go("/pm/requests"); await click(page.getByText("R0001")); await esc();
  await click(page.getByRole("tab").nth(1)); await click(page.locator("button:has-text('R000')")); await esc();
  await click(page.getByRole("button", { name: /New request|Nouvelle demande/ })); await esc();
  await go("/pm/ranking"); await click(page.locator("main button, main [role=row], main li").nth(2)); await esc();
  await go("/pm/dispatch"); await click(page.getByRole("button", { name: /^Plan|^Planifier/ })); await esc();
  await as("E21"); await go("/finance"); for (const tab of await page.getByRole("tab").all()) { await tab.click().catch(() => {}); await grab(); }
  await as("E20"); for (const u of ["/admin/users", "/admin/settings"]) { await go(u); for (const tab of await page.getByRole("tab").all()) { await tab.click().catch(() => {}); await grab(); } }
  await go("/admin/users"); await click(page.getByText("Sirine Ben Salah")); await esc(); await click(page.getByRole("button", { name: /New user|Nouvel utilisateur/ })); await esc();
  await as("E01");
  await go("/pm/archive"); await click(page.locator("main tbody tr")); await esc();
  const projects = await (await page.request.get(`${BASE}/api/projects?scope=active`, { headers: { Authorization: `Bearer ${await page.evaluate(() => sessionStorage.getItem("gpc.token"))}` } })).json().catch(() => []);
  for (const p of (Array.isArray(projects) ? projects : projects.projects ?? []).slice(0, 8)) {
    await go(`/pm/projects/${p.project_id}`);
    for (const btn of await page.locator("main button").all()) { const t = await btn.innerText().catch(() => ""); if (/Delay|Propose|Reporter|Proposer|Incident/.test(t)) { await btn.click().catch(() => {}); await grab(); await esc(); } }
  }
  for (const id of ["E02", "E03"]) { await as(id); await go("/warehouse"); await click(page.locator("main li button, main ul button").nth(1)); await go("/warehouse/count"); }
  await as("E04"); for (const u of ["/purchasing", "/purchasing/orders", "/purchasing/suppliers", "/purchasing/inventory"]) await go(u);
  await click(page.locator("main tbody tr")); await esc();
  for (const id of ["E07", "E09", "E12", "E15", "E08"]) { await as(id); await go("/crew"); }
  await as("E16"); await go("/visits"); await click(page.getByText(/R0003/)); await esc(); await click(page.getByText(/R0006/)); await esc();
  await as("E06"); await go("/hr"); await click(page.getByText("Hichem Karray").first()); await esc();
  for (const tab of await page.getByRole("tab").all()) { await tab.click().catch(() => {}); await grab(); }
  await click(page.getByRole("button", { name: /New rule|Nouvelle règle/ })); await esc();
  await as("E18"); await go("/reviews"); await click(page.getByText("R0005")); await esc();
  const out = [...all].sort();
  fs.writeFileSync(process.argv[2] || "i18n-missing.json", JSON.stringify(out, null, 1));
  console.log(`${out.length} texts without French`, errors.length ? `\nerrors: ${[...new Set(errors)].join(" | ")}` : "");
  await b.close();
})();
