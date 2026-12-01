// Product tour of GPCOps, recorded from the real app (servers running, right after `make reset`).
// One client goes through the whole flow; every team signs in with its own account to do its part.
// Usage: node scripts/product_tour.cjs <out dir> [--shots]   (--shots: screenshots after each step, no video)
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const BASE = process.env.BASE || "http://localhost:5173";
const OUT = process.argv[2] || "tour";
const SHOTS = process.argv.includes("--shots");
const STOP = process.env.STOP || "";
const ASSETS = path.join(__dirname, "scenario-assets");
const ACC = Object.fromEntries(fs.readFileSync(path.join(__dirname, "..", "data", "accounts.csv"), "utf8").trim().split(/\r?\n/).slice(1)
  .map((l) => l.split(",")).map(([id, , , email, password]) => [id, { email, password }]));
const file = (n) => path.join(ASSETS, n);
const HRID = "E06", DRIVER = "E07", PM = "E01", TECHMGR = "E18", FIN = "E21", W1 = "E02", W2 = "E03", ADMIN = "E20", BUYER = "E04", ENG = "E16";
const CLIENT = { name: "Sami Gharbi", phone: "+216 22 456 789", address: "Sayada, Monastir", lat: 35.6693, lon: 10.8925 };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of fs.readdirSync(OUT)) if (/\.(webm|png)$/.test(f)) fs.unlinkSync(path.join(OUT, f));
  const browser = await chromium.launch();
  const setup = await (await browser.newContext()).newPage();
  const tok = {};
  const tokenFor = async (id) => tok[id] ??= (await (await setup.request.post(`${BASE}/api/auth/login`, { data: ACC[id] })).json()).token;
  const api = async (method, url, id, data) => {
    const r = await setup.request.fetch(`${BASE}/api${url}`, { method, data, headers: id ? { Authorization: `Bearer ${await tokenFor(id)}` } : {}, timeout: 90000 });
    if (!r.ok()) throw new Error(`${method} ${url} ${r.status()} ${await r.text()}`);
    return r.json();
  };

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US",
    ...(SHOTS ? {} : { recordVideo: { dir: OUT, size: { width: 1280, height: 800 } } }) });
  await ctx.addInitScript(() => { localStorage.setItem("gpc.lang", "en"); });
  const main = await ctx.newPage();
  const T0 = Date.now();
  let page = main; // the crew phone screens swap this for a phone-sized page
  main.on("pageerror", (e) => console.log("PAGE ERROR", e.message));
  const wait = (ms) => page.waitForTimeout(SHOTS ? Math.min(ms, 400) : ms);
  let cap = "", shot = 0;
  const paint = () => main.evaluate((t) => {
    let el = document.getElementById("__cap");
    if (!t) { el?.remove(); return; }
    if (!el) {
      el = document.createElement("div"); el.id = "__cap";
      el.style.cssText = "position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:99999;max-width:1100px;background:rgba(20,24,38,.9);" +
        "color:#fff;font:500 17px Rubik,system-ui,sans-serif;line-height:1.35;padding:10px 20px;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.25);pointer-events:none;text-align:center";
      document.body.appendChild(el);
    }
    el.textContent = t;
  }, cap).catch(() => {});
  main.on("load", () => { paint(); });
  main.on("framenavigated", () => setTimeout(paint, 300));
  const say = async (t, ms = 2500) => { cap = t; await paint(); await wait(ms); if (SHOTS) await page.screenshot({ path: path.join(OUT, `${String(++shot).padStart(3, "0")}.png`) }); };
  const snap = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(OUT, `${String(++shot).padStart(3, "0")}-${name}.png`) }); };
  const settle = async () => { await page.waitForLoadState("networkidle").catch(() => {}); await paint(); };
  const go = async (url) => { await page.goto(BASE + url, { waitUntil: "networkidle" }); await paint(); };
  const scroll = async (loc, block = "center") => { await loc.first().evaluate((e, b) => e.scrollIntoView({ behavior: "smooth", block: b }), block).catch(() => {}); await wait(900); };
  const typeIn = async (loc, text, delay = 35) => { await loc.click(); await loc.pressSequentially(text, { delay: SHOTS ? 0 : delay }); };
  const click = async (loc, ms = 1200) => { await loc.first().scrollIntoViewIfNeeded().catch(() => {}); await loc.first().hover().catch(() => {}); await wait(350); await loc.first().click(); await wait(ms); };

  const signOut = async () => {
    cap = ""; await paint();
    await click(page.locator("button:visible", { hasText: "Sign out" }), 1200);
    await page.waitForURL(/\/login/);
    await paint();
  };
  const signIn = async (id, who) => {
    if (!page.url().includes("/login")) await go("/login");
    await say(`Sign in: ${who}`, 900);
    await typeIn(page.locator("#email"), ACC[id].email, 28);
    await typeIn(page.locator("#pw"), ACC[id].password, 22);
    await wait(400);
    await click(page.getByRole("button", { name: "Sign in" }), 1800);
    await settle();
  };
  // Phone screens: recorded in their own phone-sized window; the main video shows the captions beside it,
  // and ffmpeg places the phone recording on the right at the same moment (see phones.json).
  const phones = [];
  let phoneCtx = null;
  const BACKDROP = (title) => `<html><body style="margin:0;background:#eef2f8;font-family:Rubik,system-ui,sans-serif">
    <style>#__cap{left:90px!important;top:340px!important;bottom:auto!important;transform:none!important;max-width:560px!important;
      background:transparent!important;color:#1a1d29!important;font:500 28px/1.4 Rubik,system-ui,sans-serif!important;box-shadow:none!important;
      text-align:left!important;padding:0!important}</style>
    <div style="position:absolute;left:90px;top:210px;display:flex;align-items:center;gap:14px">
      <img src="${BASE}/gpc-mark.png" style="height:52px"><div><div style="font-weight:600;font-size:22px;color:#1a1d29">GPCOps</div>
      <div style="font-size:15px;color:#5b6475">${title}</div></div></div></body></html>`;
  const phoneOn = async (title) => {
    cap = "";
    await main.setContent(BACKDROP(title));
    phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, locale: "en-US",
      ...(SHOTS ? {} : { recordVideo: { dir: path.join(OUT, "phone"), size: { width: 390, height: 844 } } }) });
    await phoneCtx.addInitScript(() => { localStorage.setItem("gpc.lang", "en"); });
    page = await phoneCtx.newPage();
    page.on("pageerror", (e) => console.log("PHONE ERROR", e.message));
    phones.push({ start: (Date.now() - T0) / 1000 });
  };
  const phoneOff = async () => {
    const vid = page.video();
    phones.at(-1).end = (Date.now() - T0) / 1000;
    await phoneCtx.close();
    if (vid) phones.at(-1).file = await vid.path();
    page = main;
    cap = "";
    await go("/login");
  };

  let started = !process.env.START;
  const stage = async (name, fn) => {
    if (!started && name === process.env.START) started = true;
    if (!started) return;
    console.log("stage", name);
    try { await fn(); } catch (e) { await page.screenshot({ path: path.join(OUT, "zz-error.png") }); throw e; }
    await snap(name);
    if (STOP === name) { await ctx.close(); await browser.close(); process.exit(0); }
  };

  // ================================================================== 1. the client asks for an installation
  let code;
  await stage("request", async () => {
    await go("/login");
    await say("GPCOps: the operations platform of Green Power Company, Sfax", 3500);
    await say("A client starts here, without any account: “Request an installation”", 2500);
    await click(page.getByRole("link", { name: "Request an installation" }), 1500);
    await settle();
    await say("Sami Gharbi lives in Sayada (Monastir), more than 130 km from our warehouse in Sfax", 2500);
    await typeIn(page.locator("#rn"), CLIENT.name);
    await typeIn(page.locator("#rp"), CLIENT.phone);
    await typeIn(page.locator("#ra"), CLIENT.address, 25);
    await say("He places the pin on his home", 800);
    const map = page.locator(".leaflet-container").first();
    await scroll(map);
    await map.evaluate((el, c) => el.__map.flyTo([c.lat, c.lon], 12, { duration: 2.5 }), CLIENT);
    await page.waitForTimeout(3000);
    const box = await map.boundingBox();
    const pt = await map.evaluate((el, c) => { const p = el.__map.latLngToContainerPoint([c.lat, c.lon]); return { x: p.x, y: p.y }; }, CLIENT);
    await page.mouse.move(box.x + pt.x, box.y + pt.y, { steps: 12 }); await wait(300);
    await page.mouse.click(box.x + pt.x, box.y + pt.y); await wait(1200);
    await click(page.getByRole("button", { name: "Send my request" }), 2000);
    await page.waitForURL(/\/track\//);
    await settle();
    await page.evaluate(() => window.scrollTo({ top: 0 }));
    code = page.url().split("/track/")[1].split("?")[0];
    await say("Request sent: he gets a tracking code and follows everything on this page", 4000);
  });

  // ================================================================== 2. project manager accepts it
  await stage("pm-accept", async () => {
    await go("/login");
    await signIn(PM, "Mohamed Amine Trabelsi, project manager");
    await say("The project manager's day: projects to move, risks and alerts", 3500);
    await click(page.getByRole("link", { name: "Requests" }).first(), 1500);
    await settle();
    await say("New requests from the website, by phone or at the office", 2500);
    await click(page.getByText(CLIENT.name).first(), 2000);
    await say("More than 100 km from Sfax: no site visit, our online assistant collects the information", 4500);
    await click(page.getByRole("button", { name: "Accept: send to the assistant" }), 2000);
    await signOut();
  });

  // ================================================================== 3. the assistant collects the information
  const chatBox = page.getByRole("region", { name: "Assistant" });
  const answer = async (text) => {
    await typeIn(page.getByLabel("Your answer"), text, 18);
    await wait(300);
    await page.keyboard.press("Enter");
    await page.getByText("Checking…").waitFor({ state: "detached", timeout: 90000 }).catch(() => {});
    await wait(1800);
  };
  const photo = async (name) => {
    await page.locator("input[type=file]").first().setInputFiles(file(name));
    await page.waitForTimeout(500);
    await page.getByText("Checking…").waitFor({ state: "detached", timeout: 90000 }).catch(() => {});
    await wait(2500);
  };
  await stage("assistant", async () => {
    await go(`/track/${code}`);
    await say("Back on the client's page: the assistant opens and asks for his STEG bill", 3500);
    await say("He sends his water bill (SONEDE) by mistake: the AI reads the photo and refuses it", 1000);
    await photo("sonede-bill.jpg");
    await wait(1500);
    await say("Now the real STEG electricity bill: the AI reads the consumption printed on it", 1000);
    await photo("steg-bill.jpg");
    await wait(1500);
    await say("Questions are answered at any step, with fixed and checked answers", 800);
    await answer("Which documents do I need to prepare?");
    await say("A quote request in any language gets the link to our website", 800);
    await answer("Je veux un devis svp");
    await say("Twelve months of consumption, from his bills", 600);
    await answer("620, 580, 560, 600, 680, 840, 1040, 1120, 860, 660, 600, 732");
    await answer("10");
    await say("Roof and electrical connection, in his own words: the AI extracts the values", 600);
    await answer("Flat concrete roof, 10 m by 8 m, about 6 years old, good condition, no shading");
    await answer("Three-phase, main breaker 32 A");
    await say("A photo of his electrical panel, checked by the AI", 600);
    await photo("electrical-panel.jpg");
    await answer("On the garage wall");
    await say("Ownership proof and ID card: stored for our technical manager, never sent to the AI", 600);
    await photo("ownership-sample.jpg");
    await photo("cin-sample.jpg");
    await answer("none");
    await say("Complete: the system is sized automatically and goes to the technical manager", 4000);
  });

  // ================================================================== 4. technical manager approves the kit
  await stage("techmgr", async () => {
    await go("/login");
    await signIn(TECHMGR, "Leila Frikha, technical manager");
    await say("Kits to review: from the assistant or from an engineer's site visit", 3000);
    await click(page.getByText(CLIENT.name).first(), 2000);
    await say("The kit sized by the engine: panels, inverter, protections, and why each choice", 4000);
    const drawer = page.getByRole("dialog");
    await drawer.evaluate((d) => { const sc = [...d.querySelectorAll("*")].find((e) => e.scrollHeight > e.clientHeight + 50 && getComputedStyle(e).overflowY !== "visible"); if (sc) sc.scrollBy({ top: 650, behavior: "smooth" }); }).catch(() => {});
    await say("Everything the assistant collected, with the AI checks and the photos", 4500);
    await drawer.evaluate((d) => { const sc = [...d.querySelectorAll("*")].find((e) => e.scrollHeight > e.clientHeight + 50 && getComputedStyle(e).overflowY !== "visible"); if (sc) sc.scrollBy({ top: 900, behavior: "smooth" }); }).catch(() => {});
    await wait(3000);
    await say("She approves: the quotation is sent to the client", 1000);
    await click(page.getByRole("button", { name: "Approve kit and send the quotation" }), 2500);
    await signOut();
  });

  // ================================================================== 5. the client signs the quotation
  await stage("sign", async () => {
    await go(`/track/${code}`);
    const q = page.getByRole("region", { name: "Your quotation" });
    await scroll(q, "start");
    await say("His quotation: price with VAT, yearly savings and payback", 4000);
    await click(page.getByText("Show the equipment list"), 2500);
    await scroll(page.getByText("How will you pay?"), "center");
    await say("Three ways to pay: cash, bank loan, or PROSOL Elec with the ANME subsidy", 3000);
    await click(page.getByText("Bank loan", { exact: true }), 1500);
    await say("He signs with his full name and accepts the contract", 800);
    await typeIn(page.locator("#sig"), CLIENT.name, 60);
    await click(page.getByRole("checkbox"), 800);
    await click(page.getByRole("button", { name: "Accept and sign" }), 2500);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
    await say("Signed: his project is created and his STEG file starts", 4000);
  });

  // ================================================================== 6. finance validates the payment
  await stage("finance", async () => {
    await go("/login");
    await signIn(FIN, "Karim Feki, finance");
    await say("A payment counts only once finance validates it", 3000);
    await click(page.getByText(CLIENT.name).first(), 2000);
    await say("The bank loan covers the full amount: he validates it", 1500);
    await click(page.getByRole("button", { name: "Validate payment" }), 2500);
    await signOut();
  });

  // ================================================================== 7. project manager: STEG file and regional group
  let pid, rid;
  const iso = (k) => new Date(Date.now() + k * 864e5).toISOString().slice(0, 10);
  await stage("pm-steg", async () => {
    const reqs = await api("GET", "/requests", PM);
    const r = reqs.find((x) => x.tracking_code === code);
    pid = r.project_id; rid = r.request_id;
    await go("/login");
    await signIn(PM, "the project manager again");
    await say("Notifications arrive live, with their real time", 1200);
    await click(page.getByRole("button", { name: /Notifications/ }), 3500);
    await say("Each one opens its project", 1200);
    await click(page.getByText(new RegExp(`New project ${pid}`)).first(), 2000);
    await settle();
    await say(`Project ${pid}: one card from the request to the warranty`, 3500);
    await say("Far from Sfax and paid in full: it could be installed alone. First, the STEG file", 3500);
    const af = page.locator("#pd-admin");
    await scroll(af);
    await say("Documents are complete from the assistant. He records the submission to STEG…", 1000);
    await typeIn(page.locator("#afn"), "STEG-SF-2026-0412", 40);
    await click(page.getByRole("button", { name: /^Record: / }), 2000);
    await say("…and the STEG approval. Before it, no warehouse can prepare the materials", 1000);
    await click(page.getByRole("button", { name: /^Record: / }), 2500);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
    await say("The regional engine reacts at once: a group is proposed", 3500);
    await click(page.getByRole("link", { name: "Regions" }).first(), 1500);
    await settle();
    await say("Regional planning: every far project, with its payment and the reason it waits", 4000);
    await say("Sousse (A00010) was paid 50% and waited for a fully paid partner within 100 km. Sayada is 33 km away", 4500);
    const grp = page.getByText(/projects are ready for regional installation planning/).first();
    await click(grp, 2500);
    await say("The manager approves: the materials of both projects are reserved, one trip can serve both", 3000);
    await click(page.getByRole("button", { name: "Approve the group" }), 2500);
    await say("Group approved", 1500);
  });

  // ================================================================== 8. installation date, agreed with the client
  await stage("date", async () => {
    await go(`/pm/projects/${pid}`);
    await scroll(page.locator("#messages"), "start");
    await say("He proposes an installation date in the conversation with the client", 900);
    await page.locator("#cd").fill(iso(6)); await wait(600);
    await typeIn(page.getByLabel("Message to the client"), "Hello Mr Gharbi, we propose to install your system on this date.", 22);
    await click(page.getByRole("button", { name: "Send", exact: true }), 1800);
    await signOut();
    await go(`/track/${code}`);
    const msgs = page.getByRole("region", { name: "Messages" });
    await scroll(msgs, "start");
    await say("The client sees the date on his page. He is not available and asks for another day", 3000);
    await click(page.getByRole("button", { name: "Propose another date" }), 1000);
    await typeIn(page.locator("#od"), "The day after, in the morning please", 40);
    await click(page.getByRole("button", { name: "Send", exact: true }).first(), 2500);
    await go("/login");
    await signIn(PM, "the project manager");
    await go(`/pm/projects/${pid}`);
    await scroll(page.locator("#messages"), "start");
    await say("The manager reads his answer and proposes the new date", 2500);
    await page.locator("#cd").fill(iso(7)); await wait(600);
    await typeIn(page.getByLabel("Message to the client"), "Of course, see you that morning.", 25);
    await click(page.getByRole("button", { name: "Send", exact: true }), 1800);
    await signOut();
    await go(`/track/${code}`);
    await scroll(page.getByRole("region", { name: "Messages" }), "start");
    await say("He accepts the new date", 1000);
    await click(page.getByRole("button", { name: "Accept this date" }), 2500);
    await say("Confirmed. Nothing moves without the client's agreement", 3000);
    await go("/login");
    await signIn(PM, "the project manager");
    await go(`/pm/projects/${pid}`);
    await say("The client agreed: the manager accepts the project and sends it to the warehouses", 2000);
    await click(page.getByRole("button", { name: "Accept", exact: true }), 2000);
    await click(page.getByRole("button", { name: "Send to warehouses" }), 2500);
    await say("Two picking carts are created: heavy parts in warehouse 1, small parts in warehouse 2", 3500);
    await signOut();
  });

  // ================================================================== 9. warehouses pick the materials
  const cartOf = async (emp) => (await api("GET", "/warehouse/queue", emp)).open.find((c) => c.project_id === pid);
  const finishCart = async (emp) => {
    const cart = await cartOf(emp);
    for (const ln of cart.lines.filter((l) => l.qty_picked < l.qty_needed)) {
      await api("POST", `/warehouse/carts/${cart.cart_id}/light`, emp, { line_id: ln.id });
      await api("POST", `/warehouse/carts/${cart.cart_id}/scan`, emp, { line_id: ln.id, qr: `SKU|${ln.sku}`, qty: ln.qty_needed - ln.qty_picked, direction: "retrieve" });
    }
    return cart;
  };
  const approveInUi = async () => {
    await page.reload({ waitUntil: "networkidle" }); await paint();
    await click(page.getByRole("button", { name: new RegExp(pid) }), 1500);
    await click(page.getByRole("button", { name: "Approve cart" }), 1500);
    await click(page.getByRole("button", { name: "Approve and update stock" }), 2000);
  };
  let cartW2;
  await stage("warehouse", async () => {
    await go("/login");
    await signIn(W2, "Yassine Jebali, warehouse 2 (small parts)");
    await say("The warehouse sees the project ID only, never the client's name or address", 3500);
    await click(page.getByRole("button", { name: new RegExp(pid) }), 2000);
    cartW2 = await cartOf(W2);
    const ln = cartW2.lines[0];
    await say("He chooses a line: its shelf slot lights up, then he scans the box", 1000);
    await click(page.getByRole("region", { name: `Lines of ${pid}` }).getByRole("button", { name: new RegExp(ln.sku) }).first(), 1500);
    await page.getByRole("button", { name: "Enter code" }).waitFor();
    await click(page.getByRole("button", { name: "Enter code" }), 1200);
    await page.getByRole("button", { name: /SKU\|/ }).first().waitFor();
    const codes = (await page.getByRole("button", { name: /SKU\|/ }).allInnerTexts()).map((x) => (x.match(/SKU\|(\S+)/) || [])[1]).filter(Boolean);
    const look = { "INV-T6": "INV-T10", "INV-T10": "INV-T6", "BRK-AC4-16": "BRK-AC4-20", "BRK-AC4-20": "BRK-AC4-16", "BRK-AC-20": "BRK-AC-32" };
    const wrong = codes.includes(look[ln.sku]) ? look[ln.sku] : codes.find((x) => x !== ln.sku);
    const codeBtn = (sku) => page.getByRole("button", { name: new RegExp(`SKU\\|${sku.replace(/[.]/g, "\\.")}(\\s|$)`) });
    await say("He scans a look-alike box by mistake: refused on the spot", 800);
    await click(codeBtn(wrong), 2500);
    await click(page.getByRole("region", { name: `Lines of ${pid}` }).getByRole("button", { name: new RegExp(ln.sku) }).first(), 1200);
    await page.getByRole("button", { name: "Enter code" }).waitFor();
    await click(page.getByRole("button", { name: "Enter code" }), 1200);
    await say("The right box: accepted", 800);
    await click(codeBtn(ln.sku), 2500);
    await finishCart(W2);
    await say("Every line picked and checked: he approves the cart, and only now the stock changes", 1000);
    await approveInUi();
    await go(`/warehouse/label/${cartW2.cart_id}`);
    await say("The cart label, with its QR code", 3500);
    await go("/warehouse");
    await signOut();
    await signIn(W1, "Sirine Ben Salah, warehouse 1 (heavy parts)");
    await say("Warehouse 1 prepares the panels, inverter and rails the same way", 2000);
    await click(page.getByRole("button", { name: new RegExp(pid) }), 2500);
    await finishCart(W1);
    await approveInUi();
    await say("Both carts approved: they are merged into one kit with a box colour", 3000);
    await signOut();
  });

  // ================================================================== 10. purchasing watches the stock
  await stage("purchasing", async () => {
    await signIn(BUYER, "Rim Chaabane, purchasing");
    await say("Purchasing: how many days of stock are left for each part, and what to order", 4500);
    await click(page.getByRole("link", { name: "Orders" }).first(), 1500); await settle();
    await say("Purchase orders and their delivery dates", 3500);
    await click(page.getByRole("link", { name: "Suppliers" }).first(), 1500); await settle();
    await say("Suppliers compared on lead time, delays and price", 3500);
    await signOut();
  });

  // ================================================================== 11. dispatch and delivery note
  let trip, dayOk;
  await stage("dispatch", async () => {
    const det = await api("GET", `/projects/${pid}`, PM);
    for (let k = 0; k < 10 && !dayOk; k++) {
      const d = new Date(new Date(det.launch_date).getTime() + k * 864e5).toISOString().slice(0, 10);
      if ((await api("POST", "/dispatch/propose", PM, { day: d, project_ids: [pid] })).assignments?.length) dayOk = d;
    }
    await signIn(PM, "the project manager");
    await go(`/pm/dispatch?day=${dayOk}`);
    await say("Dispatch: the engine assigns a vehicle, a driver and an electrician to each trip", 3500);
    await click(page.getByRole("button", { name: "Why?" }).first(), 3000);
    await say("Every choice is explained: load, distance, driver rest, crew skills", 3500);
    await page.keyboard.press("Escape"); await wait(800);
    await click(page.getByRole("button", { name: "Approve trip" }).first(), 2500);
    const d2 = await api("GET", `/projects/${pid}`, PM);
    trip = d2.dispatches.find((d) => d.status === "approved");
    await go(`/delivery/${d2.delivery_notes[0].number}`);
    await say("A delivery note is generated for the trip: every line to check on site, to print or sign", 4500);
    await go("/pm/map");
    await say("Live map: trucks, crews and sites", 3500);
    await signOut();
  });

  // ================================================================== 12. the crew on site
  await stage("crew", async () => {
    const driver = trip.crew.find((c) => c.is_driver).employee_id;
    await phoneOn("Crew app · the driver's phone");
    await signIn(driver, "the driver, on his phone");
    const allow = page.getByRole("button", { name: "Allow position at arrival" });
    if (await allow.count()) { await say("Position is used only with his consent", 1500); await click(allow, 1500); }
    const tab = page.getByRole("button", { name: new RegExp(pid) });
    if (await tab.count()) await click(tab, 1200);
    await say("Gate check: the crew badges, the truck and the kit tags must all be there", 1500);
    for (const ref of [...trip.crew.map((c) => c.employee_id), trip.vehicle_id, pid]) {
      await click(page.getByRole("button", { name: new RegExp(`^${ref}$`) }), 500);
    }
    await wait(1500);
    await say("Departure from the warehouse and arrival on site are time-stamped", 800);
    await click(page.getByRole("button", { name: "Record departure" }), 1500);
    await click(page.getByRole("button", { name: "I have arrived" }), 1500);
    await say("The before photo must be taken within 30 minutes of arrival", 800);
    await page.locator("input[type=file]").first().setInputFiles(file("roof-before.jpg")); await wait(2500);
    await say("The client signs for the delivery", 800);
    await typeIn(page.locator("#rcv"), CLIENT.name, 40);
    await click(page.getByRole("button", { name: "Confirm delivery" }), 1500);
    await say("Installation timer", 800);
    await click(page.getByRole("button", { name: "Start install timer" }), 2000);
    await click(page.getByRole("button", { name: /Stop timer/ }), 1500);
    await say("After photo of the finished installation", 800);
    await page.locator("input[type=file]").first().setInputFiles(file("roof-after.jpg")); await wait(2500);
    const checks = ["DC polarity correct", "Frames and rails earthed", "Warning labels fixed", "Inverter running on the grid"];
    await say("Electrical tests: a bad insulation reading is refused", 800);
    await typeIn(page.locator("#tdc"), "384", 60); await typeIn(page.locator("#tins"), "0.4", 60); await typeIn(page.locator("#tea"), "12", 60);
    for (const c of checks) { await page.getByLabel(c).check(); await wait(250); }
    await click(page.getByRole("button", { name: "Save test report" }), 3000);
    await say("Fixed and measured again: the tests pass", 800);
    await page.locator("#tins").fill(""); await typeIn(page.locator("#tins"), "28", 60);
    for (const c of checks) await page.getByLabel(c).check();
    await click(page.getByRole("button", { name: "Save test report" }), 2000);
    await click(page.getByRole("button", { name: "Back at the warehouse" }), 2500);
    await say("Mission closed", 1500);
    await signOut();
    await phoneOff();
  });

  // ================================================================== 13. STEG reception, final check, after-sales
  await stage("close", async () => {
    await signIn(PM, "the project manager");
    await go(`/pm/projects/${pid}`);
    await say("Back on the project: the delivery, the site photos and the tests are on the card", 1500);
    await scroll(page.locator("#pd-photos"));
    await wait(3500);
    await scroll(page.locator("#pd-bl"));
    await wait(2500);
    await scroll(page.locator("#pd-admin"));
    await say("STEG reception and the new bidirectional meter", 800);
    for (let i = 0; i < 3; i++) await click(page.getByRole("button", { name: /^Record: / }), 1500);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
    await say("Final check: possible only when finance has validated 100% of the payments", 1000);
    await click(page.getByRole("button", { name: "Final check and payment" }), 2000);
    await click(page.getByRole("button", { name: "Close project" }), 2500);
    await say("Done: the project moves to after-sales for the warranty", 3000);
    await go(`/track/${code}`);
    await say("And the client sees it too: his system is running", 4000);
    cap = "";
    await go("/pm");
  });

  // ================================================================== 14. other workspaces
  await stage("others", async () => {
    await signOut();
    await signIn(ENG, "Yosra Ghariani, technical engineer");
    await say("Technical engineers: site visits within 100 km, with the same information blocks as the assistant", 4500);
    await signOut();
    await signIn(ADMIN, "Nesrine Ghorbel, administrator");
    await say("The administrator manages accounts and roles", 3500);
    await click(page.getByRole("link", { name: "Settings" }).first(), 1500); await settle();
    await say("Every business rule is a setting: distances, payment thresholds, prices, test limits", 4500);
    await scroll(page.getByText("Regional grouping (M10)"));
    await wait(3000);
    await say("Every screen also exists in French", 800);
    await click(page.getByRole("button", { name: "FR", exact: true }), 3500);
    await click(page.getByRole("button", { name: "EN", exact: true }), 1500);
    await say("GPCOps: from the first request to the warranty, one project card", 4000);
  });

  // ================================================================== 15. HR: punctuality, rules and bonuses
  await stage("hr", async () => {
    cap = ""; await go("/login");
    await say("New: the HR workspace. Punctuality is measured by the app itself, bonuses follow rules", 4000);
    await signIn(HRID, "Imen Kammoun, human resources");
    await say("Every commitment is timed by the app: departure, before photo on site, site visit, cart preparation", 4500);
    await say("Each employee gets a score: the share on time, minus a penalty for the average delay", 4000);
    for (const t of ["Drivers and installers", "Technical engineers", "Warehouses", "Everyone"]) {
      await say(t === "Everyone" ? "One ranking for every team" : `Filter: ${t.toLowerCase()}`, 300);
      await click(page.getByRole("button", { name: t, exact: true }), 1800);
    }
    await click(page.getByText("Hichem Karray").first(), 1500);
    await say("Hichem, driver: late 3 times in November, now 5 on time in a row", 4000);
    const dr = page.getByRole("dialog");
    await dr.evaluate((d) => { const sc = [...d.querySelectorAll("*")].find((e) => e.scrollHeight > e.clientHeight + 50 && getComputedStyle(e).overflowY !== "visible"); if (sc) sc.scrollBy({ top: 420, behavior: "smooth" }); }).catch(() => {});
    await say("Every commitment with its planned time, the real time and the delay", 4000);
    await say("The rules propose bonuses and warnings. HR decides, nothing is paid automatically", 200);
    await page.keyboard.press("Escape"); await wait(800);
    await click(page.getByRole("tab", { name: /Bonuses and warnings/ }), 3800);
    const card = (who, btn) => page.locator("div.rounded-xl.border", { hasText: who }).filter({ has: page.getByRole("button", { name: btn }) }).first();
    await say("5 on time in a row: a 50 TND bonus for Hichem. Approved: finance and Hichem are told", 800);
    await click(card("Hichem Karray", "Approve bonus").getByRole("button", { name: "Approve bonus" }), 3000);
    await say("Skander was late 4 times in November: a talk with him, not a sanction", 800);
    await click(card("Skander Mezghani", "Noted, talk with them").getByRole("button", { name: "Noted, talk with them" }), 3000);
    await click(page.getByRole("tab", { name: /^Rules/ }), 1500);
    await say("HR writes its own rules: streaks, punctual months, warnings, for one team or everyone", 4000);
    await click(page.getByRole("button", { name: "New rule" }), 1200);
    await typeIn(page.locator("#hn"), "10 on time in a row", 45);
    await page.locator("#hc").fill(""); await typeIn(page.locator("#hc"), "10", 120);
    await page.locator("#ha").fill(""); await typeIn(page.locator("#ha"), "120", 120);
    await wait(800);
    await click(page.getByRole("button", { name: "Save the rule" }), 2500);
    await say("The new rule looks back two months: the employees who earned it appear at once", 4500);
    await signOut();
    await phoneOn("Crew app · Hichem's phone");
    await signIn(DRIVER, "Hichem Karray, driver, on his phone");
    const allow = page.getByRole("button", { name: "Allow position at arrival" });
    if (await allow.count()) await click(allow, 1500);
    await say("On his phone, Hichem sees his own score, his run and his bonus: the same figures as HR", 4500);
    await click(page.getByRole("button", { name: /Notifications/ }), 3500);
    await page.keyboard.press("Escape"); await wait(500);
    await signOut();
    await phoneOff();
    await signIn(FIN, "Karim Feki, finance");
    await say("Finance receives each approved bonus, to pay it with the next payroll", 1000);
    await click(page.getByRole("button", { name: /Notifications/ }), 4000);
    await page.keyboard.press("Escape"); await wait(500);
    await signOut();
    await signIn(ADMIN, "Nesrine Ghorbel, administrator");
    await go("/admin/settings");
    await scroll(page.getByText("People and punctuality (M11)"));
    await say("Margins and the score formula are settings too", 4000);
    await say("GPCOps: operations, clients and people, in one platform", 5000);
  });

  console.log("done", code);
  fs.writeFileSync(path.join(OUT, "phones.json"), JSON.stringify(phones, null, 1));
  const mv = main.video();
  await ctx.close();
  if (mv) fs.renameSync(await mv.path(), path.join(OUT, "main.webm"));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
