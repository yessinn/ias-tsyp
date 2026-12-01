// Crew mobile flow (PWA): consent, today's mission, truck loaded (gate), departure, arrival with GPS, before photo,
// install timer, after photo, back at warehouse. Everything timestamped; GPS only with consent.
import { Camera, Flame, MapPin, OctagonX, ShieldCheck, Timer } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import VirtualGate from "../../hw/VirtualGate";
import { api, ApiError } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { day, time } from "../../lib/format";
import { useLiveRefresh } from "../../lib/live";
import { useFetch } from "../../lib/useFetch";
import KitDiagram from "../../parts/KitDiagram";
import { PartTag } from "../../parts/PartIcon";
import { VehicleImage } from "../../parts/PartImage";
import { Track } from "../../ui/dash";
import { Avatar, BoxSwatch, Button, cx, Dialog, Empty, ErrorState, Field, Input, Stepper, useToast } from "../../ui";
import { now, nowMs } from "../../lib/clock";

const SEEN = "gpc.consent.seen";

function Consent({ onDone }: { onDone: () => void }) {
  const { refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  const choose = async (gps: boolean) => {
    setBusy(true);
    await api("/crew/consent", { body: { gps } }).catch(() => {});
    localStorage.setItem(SEEN, "1");
    await refresh();
    onDone();
  };
  return (
    <div className="max-w-md mx-auto">
      <ShieldCheck size={32} strokeWidth={1.5} className="text-brand" aria-hidden />
      <h1 className="text-xl mt-3">Before your first mission</h1>
      <p className="mt-2">This app records the steps of each installation so the office knows where a project stands and can help if
        something goes wrong. It is for traceability and safety, not to judge you.</p>
      <h2 className="text-md font-semibold mt-5">What is recorded</h2>
      <ul className="mt-2 space-y-1.5 list-disc pl-5">
        <li>The time you tap each step: truck loaded, departure, arrival, install start and end, return.</li>
        <li>Before and after photos of the roof.</li>
        <li><span className="font-medium">Only if you allow it:</span> your phone position at arrival on site.</li>
      </ul>
      <p className="mt-3 text-sm text-muted">You can change this later. You see your own data; HR only sees totals.</p>
      <div className="mt-6 flex flex-col gap-3">
        <Button size="xl" variant="success" className="rounded-full font-semibold" loading={busy} onClick={() => choose(true)}>Allow position at arrival</Button>
        <Button size="xl" disabled={busy} onClick={() => choose(false)}>Continue without position</Button>
      </div>
    </div>
  );
}

/** Delivery note check on site: the materials listed are unloaded; the person receiving them gives their name. */
function DeliveryForm({ bl, busy, onSend }: { bl: any; busy: boolean; onSend: (name: string) => void }) {
  const [name, setName] = useState("");
  return (
    <div className="flex flex-col gap-3">
      <p className="font-semibold">{`Delivery note ${bl.number}`}</p>
      <ul className="text-sm rounded-lg bg-paper p-3 grid grid-cols-2 gap-x-3 gap-y-1">{bl.lines.map((l: any) => (
        <li key={l.sku} className="flex justify-between gap-2"><span className="mono">{l.sku}</span><span className="tabular-nums">× {l.qty}</span></li>))}</ul>
      <Field label="Received by (name of the person on site)" htmlFor="rcv"><Input id="rcv" value={name} onChange={(e) => setName(e.target.value)} className="h-12" /></Field>
      <Button size="xl" variant="success" className="rounded-full font-semibold" loading={busy} disabled={name.trim().length < 3} onClick={() => onSend(name)}>Confirm delivery</Button>
      <a href={`/delivery/${bl.number}`} target="_blank" rel="noreferrer" className="text-sm text-brand underline text-center">Open the delivery note</a>
    </div>
  );
}

const CHECKS: [string, string][] = [["polarity", "DC polarity correct"], ["earthing", "Frames and rails earthed"],
  ["labels", "Warning labels fixed"], ["inverter_on", "Inverter running on the grid"]];

/** Commissioning tests: three measures and four checks. The crew cannot leave the site before they pass. */
function TestsForm({ last, busy, onSend }: { last: any; busy: boolean; onSend: (b: any) => void }) {
  const [v, setV] = useState({ dc: "", ins: "", earth: "" });
  const [c, setC] = useState<Record<string, boolean>>({});
  const n = (x: string) => Number(x.replace(",", "."));
  const ready = [v.dc, v.ins, v.earth].every((x) => x !== "" && !Number.isNaN(n(x)));
  return (
    <div className="flex flex-col gap-3">
      <p className="font-semibold">Electrical tests before leaving</p>
      {last && !last.ok && <ul className="rounded-lg bg-blocked-bg text-blocked text-sm p-3 list-disc pl-6">{last.reasons.map((r: string) => <li key={r}>{r}</li>)}</ul>}
      <div className="grid grid-cols-3 gap-2">
        <Field label="DC voltage (V)" htmlFor="tdc"><Input id="tdc" inputMode="decimal" value={v.dc} onChange={(e) => setV({ ...v, dc: e.target.value })} className="h-12 text-center mono" /></Field>
        <Field label="Insulation (MΩ)" htmlFor="tins"><Input id="tins" inputMode="decimal" value={v.ins} onChange={(e) => setV({ ...v, ins: e.target.value })} className="h-12 text-center mono" /></Field>
        <Field label="Earth (Ω)" htmlFor="tea"><Input id="tea" inputMode="decimal" value={v.earth} onChange={(e) => setV({ ...v, earth: e.target.value })} className="h-12 text-center mono" /></Field>
      </div>
      <div className="flex flex-col">{CHECKS.map(([k, l]) => (
        <label key={k} className="flex items-center gap-3 h-11 cursor-pointer"><input type="checkbox" className="w-5 h-5" checked={!!c[k]} onChange={(e) => setC({ ...c, [k]: e.target.checked })} />{l}</label>))}</div>
      <Button size="xl" variant="success" className="rounded-full font-semibold" loading={busy} disabled={!ready}
        onClick={() => onSend({ dc_voltage_v: n(v.dc), insulation_mohm: n(v.ins), earth_ohm: n(v.earth), checks: c })}>Save test report</Button>
    </div>
  );
}

/** Before photo within N minutes of arrival (traceability); after that it is still taken but reported. */
function PhotoDeadline({ arrived, limit }: { arrived: string; limit: number }) {
  const [now, setNow] = useState(nowMs());
  useEffect(() => { const t = setInterval(() => setNow(nowMs()), 1000); return () => clearInterval(t); }, []);
  const left = Math.round((new Date(arrived).getTime() + limit * 60000 - now) / 1000);
  const mm = String(Math.floor(Math.abs(left) / 60)).padStart(2, "0"), ss = String(Math.abs(left) % 60).padStart(2, "0");
  return left >= 0
    ? <p className={cx("text-center font-medium", left < 300 ? "text-risk" : "text-muted")}>{`Before photo within ${limit} min of arrival: ${mm}:${ss} left`}</p>
    : <p className="text-center font-medium text-blocked">{`Late by ${mm}:${ss}. Take it now: the office will be told.`}</p>;
}

function Elapsed({ since }: { since: string }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.floor((nowMs() - new Date(since).getTime()) / 1000));
  return <span className="mono text-xl">{String(Math.floor(s / 3600)).padStart(2, "0")}:{String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:{String(s % 60).padStart(2, "0")}</span>;
}

/** The employee's own punctuality, measured by the app (same figures HR sees). */
function MyPunctuality() {
  const { data } = useFetch<any>("/hr/me");
  useLiveRefresh(["notification"], () => {});
  if (!data || data.score === null) return null;
  const next = 5 - (data.streak % 5);
  return (
    <section className="panel p-4" aria-label="My punctuality">
      <div className="flex items-center gap-3">
        <span className="w-11 h-11 rounded-full bg-ok-bg text-ok grid place-items-center"><Flame size={20} aria-hidden /></span>
        <div className="flex-1 min-w-0"><p className="font-semibold">{`${data.streak} on time in a row`}</p>
          <p className="text-sm text-muted">{data.streak >= 5 && data.streak % 5 === 0 ? "Bonus earned for this run." : `${next} more on time for the next bonus.`}</p></div>
        <div className="text-right"><p className="text-2xl font-semibold tabular-nums">{data.score}</p><p className="text-xs text-muted">score</p></div>
      </div>
      <div className="flex gap-1 mt-3">{data.last.map((x: any, i: number) => (
        <span key={i} className={cx("flex-1 h-2 rounded-full", x.on_time ? "bg-ok" : "bg-blocked")} title={x.on_time ? "On time" : `${Math.round(x.late_min)} min late`} />))}</div>
      {data.bonus_tnd > 0 && <p className="text-xs text-muted mt-2">{`Bonuses approved so far: ${data.bonus_tnd} TND`}</p>}
    </section>
  );
}

export default function Mission() {
  const { user } = useAuth();
  const [consented, setConsented] = useState(() => !!localStorage.getItem(SEEN) || user!.gps_consent);
  const { data, error, loading, reload } = useFetch<any[]>("/crew/missions");
  const [sel, setSel] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [inc, setInc] = useState<{ open: boolean; type: string }>({ open: false, type: "" });
  const toast = useToast();
  useLiveRefresh(["project", "notification"], reload);

  if (!consented) return <Consent onDone={() => setConsented(true)} />;
  if (error) return <ErrorState error={error} retry={reload} />;
  if (loading && !data) return <div className="max-w-md mx-auto space-y-3"><div className="skeleton h-8 w-48" /><div className="skeleton h-40" /></div>;
  if (!data || data.length === 0)
    return <div className="max-w-md mx-auto flex flex-col gap-4"><MyPunctuality />
      <Empty art="sun" title="No mission assigned." body="When the manager approves a trip with you in the crew, it appears here with a notification." /></div>;

  const m = data[Math.min(sel, data.length - 1)];
  const step = async (key: string, fn: () => Promise<any>, ok: string) => {
    setBusy(key); setErr(null);
    try { await fn(); toast({ kind: "ok", title: ok }); await reload(); } catch (e) { setErr(e as ApiError); } finally { setBusy(null); }
  };
  const base = `/crew/missions/${m.dispatch_id}`;
  const arrive = () => step("arrive", async () => {
    let pos: { lat?: number; lon?: number } = {};
    if (user!.gps_consent && navigator.geolocation) {
      pos = await new Promise((res) => navigator.geolocation.getCurrentPosition(
        (p) => res({ lat: p.coords.latitude, lon: p.coords.longitude }),
        () => res({ lat: m.lat + 0.0002, lon: m.lon - 0.0002 }), // demo laptop: simulated position near the site
        { timeout: 4000 }));
    }
    await api(`${base}/arrive`, { body: pos });
  }, "Arrival recorded");
  const photo = (kind: "before" | "after") => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const fd = new FormData(); fd.append("kind", kind); fd.append("file", f);
    step(kind, () => api(`${base}/photo`, { form: fd }), `${kind === "before" ? "Before" : "After"} photo saved`);
    e.target.value = "";
  };

  const steps = [
    { label: "Truck loaded", done: ["LOADED", "ON_SITE", "INSTALLED"].includes(m.state) },
    { label: "Departure", done: !!m.departed_at, detail: m.departed_at && time(m.departed_at) },
    { label: "Arrival on site", done: !!m.arrived_at, detail: m.arrived_at && time(m.arrived_at) },
    { label: "Before photo", done: !!m.photos.before },
    { label: "Delivery confirmed", done: !m.delivery || !!m.delivery.confirmed_at, detail: m.delivery?.confirmed_at ? m.delivery.number : undefined },
    { label: "Install timer", done: !!m.install_finished_at, detail: m.install_started_at && `${time(m.install_started_at)}–${m.install_finished_at ? time(m.install_finished_at) : "running"}` },
    { label: "After photo", done: !!m.photos.after },
    { label: "Electrical tests", done: !!m.tests?.ok, detail: m.tests && !m.tests.ok ? "failed, fix and test again" : undefined },
    { label: "Back at warehouse", done: m.state === "INSTALLED" || !!m.returned_at },
  ];
  const cur = steps.findIndex((s) => !s.done);
  const PhotoBtn = ({ kind }: { kind: "before" | "after" }) => (
    <label className="flex items-center justify-center gap-2 h-14 w-full rounded-full bg-success text-white font-semibold text-md cursor-pointer shadow-card hover:bg-success-ink focus-within:outline focus-within:outline-2 focus-within:outline-brand">
      <Camera size={20} aria-hidden />{busy === kind ? "Uploading…" : kind === "before" ? "Take the before photo" : "Take the after photo"}
      <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={photo(kind)} />
    </label>
  );

  let action: JSX.Element | null = null;
  if (m.state === "DISPATCH_APPROVED")
    action = m.carts_ready ? <VirtualGate compact refs={[...m.crew.map((c: any) => c.employee_id), m.vehicle_id, m.project_id]} onLoaded={reload} />
      : <p className="text-risk flex gap-2"><OctagonX size={18} aria-hidden />Carts are not all approved yet. Wait for the warehouses.</p>;
  else if (m.state === "LOADED" && !m.departed_at) action = <Button size="xl" variant="success" className="rounded-full font-semibold" loading={busy === "dep"} onClick={() => step("dep", () => api(`${base}/depart`, { body: {} }), "Departure recorded")}>Record departure</Button>;
  else if (m.state === "LOADED") action = <Button size="xl" variant="success" className="rounded-full font-semibold" loading={busy === "arrive"} icon={<MapPin size={20} aria-hidden />} onClick={arrive}>I have arrived</Button>;
  else if (m.state === "ON_SITE" && !m.photos.before) action = <div className="flex flex-col gap-3">
    <PhotoDeadline arrived={m.arrived_at} limit={m.before_photo_max_min} /><PhotoBtn kind="before" /></div>;
  else if (m.state === "ON_SITE" && m.delivery && !m.delivery.confirmed_at) action = <DeliveryForm bl={m.delivery} busy={busy === "dl"}
    onSend={(received_by) => step("dl", () => api(`${base}/delivery`, { body: { received_by } }), "Delivery confirmed")} />;
  else if (m.state === "ON_SITE" && !m.install_started_at) action = <Button size="xl" variant="success" className="rounded-full font-semibold" icon={<Timer size={20} aria-hidden />} loading={busy === "ts"} onClick={() => step("ts", () => api(`${base}/timer/start`, { body: {} }), "Install timer started")}>Start install timer</Button>;
  else if (m.state === "ON_SITE" && !m.install_finished_at)
    action = <div className="flex flex-col gap-3"><p className="text-center">Installing for <Elapsed since={m.install_started_at} /> <span className="text-sm text-muted">(standard {m.install_hours} h)</span></p>
      <Button size="xl" variant="success" className="rounded-full font-semibold" loading={busy === "tst"} onClick={() => step("tst", () => api(`${base}/timer/stop`, { body: {} }), "Install timer stopped")}>Stop timer, installation done</Button></div>;
  else if (m.state === "ON_SITE" && !m.photos.after) action = <PhotoBtn kind="after" />;
  else if (m.state === "ON_SITE" && !m.tests?.ok) action = <TestsForm last={m.tests} busy={busy === "tests"}
    onSend={(body) => step("tests", () => api(`${base}/tests`, { body }), "Test report saved")} />;
  else if (m.state === "ON_SITE") action = <Button size="xl" variant="success" className="rounded-full font-semibold" loading={busy === "fin"} onClick={() => step("fin", () => api(`${base}/finish`, { body: {} }), "Back at warehouse. Mission closed.")}>Back at the warehouse</Button>;
  else if (m.state === "INSTALLED") action = <p className="text-ok font-medium text-center">Mission complete. The manager does the final check.</p>;
  else if (m.state === "STOCK_REQUESTED" || m.ticket_id) action = <p className="text-blocked">Incident ticket {m.ticket_id}: the warehouses are re-picking. Your trip restarts after the gate check.</p>;

  const pct = m.state === "ON_SITE" || m.state === "INSTALLED" ? 100 : m.departed_at ? 50 : m.state === "LOADED" ? 8 : 0;
  const first = user!.name.split(" ")[0];
  return (
    <div className="max-w-md mx-auto pb-8 -mt-7 -mx-4 sm:mx-auto">
      <header className="bg-brand text-white rounded-b-[28px] px-5 pt-5 pb-7 shadow-card">
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-white"><Avatar name={user!.name} size={44} /></span>
          <div className="min-w-0"><p className="text-lg font-semibold leading-tight">Hi, {first}</p>
            <p className="text-sm text-white/80">{day(now())} · trip <span className="mono">{m.trip_id}</span></p></div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2 text-sm">
          <span className="rounded-full bg-white/15 px-3 py-1">{user!.is_driver ? "Driver" : "Installer"}</span>
          {user!.electrician_certified && <span className="rounded-full bg-white/15 px-3 py-1">Electrician</span>}
          <span className="rounded-full bg-white/15 px-3 py-1">{user!.gps_consent ? "Position at arrival: on" : "Position: off"}</span>
        </div>
      </header>

      <div className="px-4 sm:px-0 flex flex-col gap-4 -mt-4">
        <MyPunctuality />
        {data.length > 1 && (
          <div className="flex gap-2 overflow-x-auto pt-1">{data.map((x, i) => (
            <button key={x.dispatch_id} onClick={() => setSel(i)} aria-pressed={i === sel}
              className={cx("h-10 px-4 rounded-full text-sm whitespace-nowrap shadow-card cursor-pointer", i === sel ? "bg-ink text-white" : "bg-surface")}>
              {day(x.date)} <span className="mono">{x.project_id}</span></button>))}</div>)}

        <section className="panel p-5 rounded-2xl" aria-label="Current mission">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0"><p className="text-sm text-muted">Current mission</p>
              <p className="text-xl font-semibold leading-tight">{m.client_name}</p>
              <p className="text-sm text-muted mt-0.5"><span className="mono">{m.project_id}</span> · {m.town}</p></div>
            {m.box_color && <BoxSwatch color={m.box_color} size={16} />}
          </div>
          <div className="mt-4"><Track from="W1 Sfax" to={m.town} pct={pct} note={m.departed_at ? "On the way" : "At the warehouse"} eta={day(m.date)} /></div>
        </section>

        <section className="flex flex-col gap-2.5" aria-label="Route">
          <div className="rounded-2xl bg-brand text-white p-4 flex gap-3 items-center">
            <span className="w-11 h-11 rounded-xl bg-white/15 grid place-items-center shrink-0"><MapPin size={20} aria-hidden /></span>
            <div><p className="text-xs text-white/80">Pickup point</p><p className="font-medium">W1 Entrepot lourd, Sfax</p></div>
          </div>
          <div className="rounded-2xl bg-surface shadow-card p-4 flex gap-3 items-center">
            <span className="w-11 h-11 rounded-xl bg-brand-tint text-brand grid place-items-center shrink-0"><MapPin size={20} aria-hidden /></span>
            <div className="min-w-0"><p className="text-xs text-muted">Destination</p><p className="font-medium truncate">{m.client_name}, {m.town}</p>
              <p className="text-xs text-muted mono">{m.lat.toFixed(4)}, {m.lon.toFixed(4)}</p></div>
          </div>
          <a href={`geo:${m.lat},${m.lon}`} className="h-12 rounded-full border-2 border-brand text-brand font-medium grid place-items-center hover:bg-brand-tint">View location on map</a>
        </section>

        <section className="panel p-4 rounded-2xl" aria-label="Next step">
          {err && <div className="mb-3"><ErrorState error={err} /></div>}
          {action}
        </section>

        <section className="panel p-5 rounded-2xl" aria-label="Progress"><Stepper vertical steps={steps.map((s, i) => ({ ...s, current: i === cur }))} /></section>

        <KitTicket m={m} driver={m.crew.find((c: any) => c.is_driver)?.name ?? "—"} />

        <section className="panel p-4 rounded-2xl" aria-label="Crew and materials">
          <div className="flex items-center gap-3">
            <span className="flex -space-x-1">{m.crew.map((c: any) => <Avatar key={c.employee_id} name={c.name} size={34} ring />)}</span>
            <span className="text-sm text-muted truncate">{m.crew.map((c: any) => c.name.split(" ")[0] + (c.is_driver ? " (driver)" : "")).join(", ")}</span>
          </div>
          <details className="mt-2"><summary className="cursor-pointer h-11 flex items-center font-medium">Materials ({m.materials.length} lines)</summary>
            <KitDiagram compact lines={Object.fromEntries(m.materials.map((x: any) => [x.sku, x.qty]))} />
            <ul className="text-sm space-y-2 py-2">{m.materials.map((x: any) => <li key={x.sku} className="flex items-center justify-between gap-2"><PartTag sku={x.sku} sub={x.name} /><span className="mono text-md">× {x.qty}</span></li>)}</ul></details>
        </section>

        {["LOADED", "ON_SITE"].includes(m.state) && <Button size="xl" className="rounded-full text-blocked border-blocked" icon={<OctagonX size={18} aria-hidden />} onClick={() => setInc({ open: true, type: "" })}>Report a problem</Button>}
        {!user!.gps_consent && <p className="text-sm text-muted text-center">Position is not recorded. <button className="text-brand underline" onClick={() => { localStorage.removeItem(SEEN); setConsented(false); }}>Change</button></p>}
      </div>

      <Dialog open={inc.open} title="Report a problem" onClose={() => setInc({ open: false, type: "" })}
        actions={<><Button size="lg" onClick={() => setInc({ open: false, type: "" })}>Cancel</Button>
          <Button size="lg" variant="danger" disabled={inc.type.trim().length < 3} loading={busy === "inc"} onClick={() => step("inc", async () => {
            await api("/incidents", { body: { project_id: m.project_id, type: inc.type } }); setInc({ open: false, type: "" });
          }, "Red ticket raised. The office is informed.")}>Raise red ticket</Button></>}>
        <Field label="What is wrong" htmlFor="ct"><Input id="ct" className="h-12 text-md" value={inc.type} placeholder="Earth cable missing" onChange={(e) => setInc({ ...inc, type: e.target.value })} /></Field>
      </Dialog>
    </div>
  );
}

/** Boarding-pass style ticket: vehicle, driver, project and the box label QR (GPC|project|W1|colour). */
function KitTicket({ m, driver }: { m: any; driver: string }) {
  const [svg, setSvg] = useState("");
  const payload = `GPC|${m.project_id}|W1|${m.box_color ?? "pending"}`;
  useEffect(() => { QRCode.toString(payload, { type: "svg", margin: 0 }).then(setSvg); }, [payload]);
  return (
    <section className="rounded-2xl bg-surface shadow-card overflow-hidden" aria-label="Kit ticket">
      <div className="bg-brand text-white px-5 py-3 flex items-center justify-between"><span className="font-semibold">Kit ticket</span><span className="mono">{m.project_id}</span></div>
      <div className="p-5 grid grid-cols-[1fr_auto] gap-4 items-center">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <div><dt className="text-muted text-xs">Vehicle</dt><dd className="font-medium">{m.vehicle}</dd></div>
          <div><dt className="text-muted text-xs">Plate</dt><dd className="mono">{m.plate}</dd></div>
          <div><dt className="text-muted text-xs">Driver</dt><dd className="font-medium">{driver}</dd></div>
          <div><dt className="text-muted text-xs">Box colour</dt><dd className="capitalize">{m.box_color ?? "pending"}</dd></div>
        </dl>
        <div className="w-24 h-24" role="img" aria-label={`QR code ${payload}`} dangerouslySetInnerHTML={{ __html: svg }} />
      </div>
      <div className="border-t border-dashed border-line px-5 py-3 flex items-center gap-3">
        <span className="w-24 h-14 rounded-md bg-paper overflow-hidden grid place-items-center"><VehicleImage id={m.vehicle_id} alt={m.vehicle} className="h-14 w-24" /></span>
        <p className="text-xs text-muted">Show this ticket at the gate if a tag does not read.</p>
      </div>
    </section>
  );
}
