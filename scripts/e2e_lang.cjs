// Browser check: the whole platform switches between English and French, and back.
const fs = require("fs"); const path = require("path"); const { chromium } = require("playwright");
const ACC = Object.fromEntries(fs.readFileSync(path.join(__dirname, "..", "data", "accounts.csv"), "utf8").trim().split(/\r?\n/).slice(1)
  .map((l) => l.split(",")).map(([id, , , email, password]) => [id, { email, password }]));
const BASE = process.env.BASE || "http://localhost:5173";
let n = 0; const ok = (c, w) => { n++; if (!c) { console.error(`✗ ${n}. ${w}`); process.exit(1); } console.log(`✓ ${n}. ${w}`); };
const seen = (l) => l.waitFor({ timeout: 6000 }).then(() => true).catch(() => false);
(async () => {
  const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US" })).newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + "/login", { waitUntil: "networkidle" });
  ok(await seen(page.getByRole("button", { name: "Sign in" })), "English by default for an English browser");
  await page.getByRole("button", { name: "FR" }).click();
  ok(await seen(page.getByRole("button", { name: "Se connecter" })), "sign-in page switches to French");
  await page.locator("#email").fill(ACC.E01.email); await page.locator("#pw").fill("bad");
  await page.getByRole("button", { name: "Se connecter" }).click();
  ok(await seen(page.getByText("E-mail ou mot de passe incorrect.")), "server error shown in French");
  await page.locator("#pw").fill(ACC.E01.password); await page.getByRole("button", { name: "Se connecter" }).click();
  await page.waitForURL("**/pm");
  ok(await seen(page.getByRole("heading", { name: "Tableau de bord" })), "dashboard in French after sign-in (choice remembered)");
  ok(await seen(page.getByRole("link", { name: "Tournées" })), "navigation in French");
  ok(/(lun|mar|mer|jeu|ven|sam|dim)\. \d+ (janv|févr|mars|avr|mai|juin|juil|août|sept|oct|nov|déc)/.test(await page.locator("main").innerText()), "dates in French");
  await page.getByRole("link", { name: "Priorités" }).first().click();
  ok(await seen(page.getByText(/Quel projet en attente lancer en premier/)), "ranking page in French");
  await page.getByRole("button", { name: "EN" }).click();
  ok(await seen(page.getByText(/Which waiting project to launch first/)), "switches back to English on the same page");
  await page.goto(BASE + "/track/MDN2H7P4QE", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "FR" }).click();
  ok(await seen(page.getByText("Parlez-nous de votre maison")), "client portal in French");
  ok(await seen(page.getByText(/Envoyez une photo de votre dernière facture/)), "assistant messages in French");
  ok(errors.length === 0, "no JavaScript errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await b.close();
})();
