// Browser check: the administrator creates a user; the user must change the temporary password at first sign-in.
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const ACC = Object.fromEntries(fs.readFileSync(path.join(__dirname, "..", "data", "accounts.csv"), "utf8").trim().split(/\r?\n/).slice(1)
  .map((l) => l.split(",")).map(([id, , , email, password]) => [id, { email, password }]));
const BASE = process.env.BASE || "http://localhost:5173";
const SHOTS = process.env.SHOTS;
let n = 0; const ok = (c, w) => { n++; if (!c) { console.error(`✗ ${n}. ${w}`); process.exit(1); } console.log(`✓ ${n}. ${w}`); };
const seen = (l) => l.waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const shot = async (name) => { if (SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: path.join(SHOTS, name) }); } };
  const signIn = async (email, pw) => {
    await page.goto(BASE + "/login", { waitUntil: "networkidle" });
    await page.locator("#email").fill(email); await page.locator("#pw").fill(pw);
    await page.getByRole("button", { name: "Sign in" }).click();
  };
  const who = `Salma Test${Date.now() % 100000}`;
  await signIn(ACC.E20.email, ACC.E20.password);
  await page.waitForURL("**/admin/users");
  ok(await seen(page.getByText("ahmad.bensalah.pm@gpc.com")), "administrator sees the users list");
  await shot("users-list.png");
  await page.getByRole("button", { name: "New user" }).click();
  await page.locator("#un").fill(who); await page.locator("#ut").fill("Technical engineer");
  await page.locator("#ur").selectOption("tech_eng");
  await shot("users-new.png");
  await page.getByRole("button", { name: "Create account" }).click();
  const email = (await page.locator("dialog .mono, [role=dialog] .mono").first().innerText()).trim();
  const temp = (await page.locator("[role=dialog] .mono.text-xl, dialog .mono.text-xl").innerText()).trim();
  ok(/\.tech@gpc\.com$/.test(email) && /^Gpc-/.test(temp), `account created: ${email}`);
  await shot("users-temp-password.png");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByTitle("Sign out").click();

  await signIn(email, temp);
  await page.waitForURL("**/account");
  ok(await seen(page.getByText("Choose your password")), "first sign-in goes to the password change");
  await shot("account-first-sign-in.png");
  await page.goto(BASE + "/visits");
  ok(await page.waitForURL("**/account", { timeout: 6000 }).then(() => true).catch(() => false), "other pages stay closed until the password is changed");
  await page.locator("#cur").fill(temp); await page.locator("#npw").fill("Salma2026pass"); await page.locator("#npw2").fill("Salma2026pass");
  await page.getByRole("button", { name: "Save password" }).click();
  await page.waitForURL("**/visits");
  ok(true, "password changed; technical engineer lands on Site visits");
  await page.getByTitle("Sign out").click();
  await signIn(email, temp);
  ok(await seen(page.getByText("Wrong email or password.")), "temporary password no longer works");
  await page.locator("#pw").fill("Salma2026pass"); await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/visits");
  ok(true, "new password works");
  ok(errors.length === 0, "no JavaScript errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await b.close();
})();
