// Client requests, staff side: manager inbox, technical engineer visits, technical manager reviews.
import { Bot, CalendarClock, Check, CheckCircle2, ClipboardList, FileImage, HardHat, MapPin, OctagonX, Phone, Plus, ShieldCheck, Sparkles, Undo2 } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError, getToken } from "../../lib/api";
import { day, dayTime, isoDay, num } from "../../lib/format";
import { useLiveRefresh } from "../../lib/live";
import { useFetch } from "../../lib/useFetch";
import KitDiagram from "../../parts/KitDiagram";
import { PartTag } from "../../parts/PartIcon";
import { Button, Chip, cx, Drawer, Empty, ErrorState, Field, Input, PageHeader, Reasons, Select, Tabs, useToast } from "../../ui";
import { CardHeader, ListRow, StatStrip } from "../../ui/dash";
import MapView from "../../ui/MapView";
import { nowMs } from "../../lib/clock";

const STATUS: Record<string, [string, "risk" | "brand" | "ok" | "blocked" | "neutral"]> = {
  SUBMITTED: ["New", "risk"], SURVEY_SCHEDULED: ["Visit planned", "brand"], CHATBOT: ["Assistant", "brand"], INFO_COMPLETE: ["Info complete", "brand"],
  KIT_PROPOSED: ["Kit to review", "risk"], QUOTE_SENT: ["Quote sent", "brand"], APPROVED: ["Project created", "ok"], REJECTED: ["Declined", "blocked"],
  DECLINED: ["Quote declined", "blocked"],
};
const fileUrl = (id: number) => `/api/request-files/${id}?token=${encodeURIComponent(getToken() ?? "")}`;
const RADIUS = 100;

function StatusChip({ s }: { s: string }) { const [l, k] = STATUS[s] ?? [s, "neutral"]; return <Chip kind={k}>{l}</Chip>; }

/** The 5 information blocks, checks and documents of a request (read-only). */
export function RequestInfo({ r }: { r: any }) {
  const i = r.info ?? {};
  const months: number[] = i.consumption?.monthly_kwh ?? [];
  const max = Math.max(1, ...months);
  const blocks: [string, [string, any][]][] = [
    ["Consumption", [["Yearly", months.length ? `${num(months.reduce((a, b) => a + b, 0))} kWh` : "—"], ["Expected increase", i.consumption?.increase_pct != null ? `${i.consumption.increase_pct}%` : "—"]]],
    ["Property and roof", [["Roof", i.property?.roof_type ?? "—"], ["Size", i.property?.length_m ? `${i.property.length_m} × ${i.property.width_m} m` : "—"],
      ["Age, condition", i.property?.age_years != null ? `${i.property.age_years} years, ${i.property.condition}` : "—"], ["Shading", i.property?.shading ?? "—"]]],
    ["Electrical", [["Connection", i.electrical?.phase ? `${i.electrical.phase}-phase` : "—"], ["Main breaker", i.electrical?.main_breaker_a ? `${i.electrical.main_breaker_a} A` : "—"]]],
    ["Preferences", [["System", "Grid-connected"], ["Inverter", i.preferences?.inverter_location ?? "—"]]],
    ["Documents", [["Ownership", i.documents?.ownership ? "Received" : "—"], ["National ID", i.documents?.cin ? "Received" : "—"], ["STEG file", i.documents?.steg ? "Received" : "—"]]],
  ];
  return (
    <div className="flex flex-col gap-5">
      {months.length === 12 && (
        <div>
          <p className="text-sm font-medium mb-2">Monthly consumption (STEG), kWh</p>
          <div className="flex items-end gap-1.5 h-24" role="img" aria-label={`Monthly kWh: ${months.join(", ")}`}>
            {months.map((v, k) => <div key={k} className="flex-1 flex flex-col items-center gap-1"><span className="text-[11px] text-muted tabular-nums">{v}</span>
              <span className="w-full rounded-t bg-brand" style={{ height: `${(v / max) * 64}px` }} /></div>)}
          </div>
        </div>)}
      <div className="grid sm:grid-cols-2 gap-3">
        {blocks.map(([t, rows]) => (
          <div key={t} className="rounded-lg border border-line p-3">
            <p className="text-sm font-semibold mb-1.5">{t}</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">{rows.map(([k, v]) => <Fragment key={k}><dt className="text-muted">{k}</dt><dd className="capitalize">{v}</dd></Fragment>)}</dl>
          </div>))}
      </div>
      {r.checks?.length > 0 && (
        <div>
          <p className="text-sm font-medium mb-2">Checks</p>
          <ul className="flex flex-col gap-1.5">{r.checks.map((c: any, k: number) => (
            <li key={k} className="flex items-start gap-2 text-sm">
              {c.ok ? <CheckCircle2 size={15} className="text-ok mt-0.5 shrink-0" aria-hidden /> : <OctagonX size={15} className="text-blocked mt-0.5 shrink-0" aria-hidden />}
              <span className="flex-1">{c.note}</span>{c.method === "ai" && <Chip kind="brand">AI check</Chip>}</li>))}</ul>
        </div>)}
      {r.files?.length > 0 && (
        <div>
          <p className="text-sm font-medium mb-2">Photos and documents</p>
          <div className="grid grid-cols-3 gap-2">{r.files.map((f: any) => (
            <a key={f.id} href={fileUrl(f.id)} target="_blank" rel="noreferrer" className="rounded-lg border border-line overflow-hidden hover:border-brand">
              <img src={fileUrl(f.id)} alt={`${f.kind} photo`} className="w-full h-24 object-cover bg-paper" onError={(e) => (e.currentTarget.style.display = "none")} />
              <span className="block px-2 py-1 text-xs capitalize">{f.kind}{f.check_ok === false && <span className="text-blocked"> · refused</span>}</span></a>))}</div>
        </div>)}
    </div>
  );
}

// ---------------------------------------------------------------- manager inbox
export function RequestsInbox() {
  const { data, error, reload } = useFetch<any[]>("/requests");
  const engs = useFetch<any[]>("/requests/engineers");
  const toast = useToast();
  const [tab, setTab] = useState("new");
  const [open, setOpen] = useState<string | null>(null);
  const [eng, setEng] = useState("");
  const [when, setWhen] = useState(`${isoDay(new Date(nowMs() + 864e5))}T09:30`);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [params, setParams] = useSearchParams();
  const adding = params.get("new") === "1";
  useEffect(() => { const o = params.get("open"); if (o) setOpen(o); }, [params]);
  const [nf, setNf] = useState({ name: "", phone: "", address: "", lat: 34.7406, lon: 10.7603 });
  const [picked, setPicked] = useState(false);
  const [made, setMade] = useState<{ tracking_code: string; request_id: string } | null>(null);
  useLiveRefresh(["notification"], reload);
  const rows = data ?? [];
  const register = async () => {
    setBusy(true); setErr(null);
    try { setMade(await api<any>("/requests", { body: nf })); reload(); } catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  };
  const closeNew = () => { setParams({}); setMade(null); setPicked(false); setNf({ name: "", phone: "", address: "", lat: 34.7406, lon: 10.7603 }); };
  const list = rows.filter((r) => (tab === "new" ? r.status === "SUBMITTED" : tab === "study" ? ["SURVEY_SCHEDULED", "CHATBOT", "INFO_COMPLETE", "KIT_PROPOSED", "QUOTE_SENT"].includes(r.status) : ["APPROVED", "REJECTED", "DECLINED"].includes(r.status)));
  const r = rows.find((x) => x.request_id === open);
  const act = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true); setErr(null);
    try { await fn(); toast({ kind: "ok", title: ok }); setOpen(null); reload(); } catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  };
  return (
    <div className="max-w-[1400px] flex flex-col gap-5">
      <PageHeader title="Client requests" context="Every project starts here. Within 100 km of Sfax a technical engineer visits; further away the assistant collects the information."
        action={<Button variant="primary" size="lg" icon={<Plus size={17} aria-hidden />} onClick={() => setParams({ new: "1" })}>New request</Button>} />
      {error && <ErrorState error={error} retry={reload} />}
      <StatStrip items={[
        { icon: <ClipboardList size={20} aria-hidden />, label: "New requests", value: data ? rows.filter((x) => x.status === "SUBMITTED").length : "…", tone: rows.some((x) => x.status === "SUBMITTED") ? "risk" : undefined },
        { icon: <HardHat size={20} aria-hidden />, label: "Site visits planned", value: data ? rows.filter((x) => x.status === "SURVEY_SCHEDULED").length : "…" },
        { icon: <Bot size={20} aria-hidden />, label: "With the assistant", value: data ? rows.filter((x) => x.status === "CHATBOT").length : "…" },
        { icon: <ShieldCheck size={20} aria-hidden />, label: "Kits to review", value: data ? rows.filter((x) => x.status === "KIT_PROPOSED").length : "…" },
      ]} />
      <section className="panel">
        <div className="px-5 pt-2"><Tabs value={tab} onChange={setTab} tabs={[
          { key: "new", label: "New", count: rows.filter((x) => x.status === "SUBMITTED").length },
          { key: "study", label: "In study", count: rows.filter((x) => ["SURVEY_SCHEDULED", "CHATBOT", "INFO_COMPLETE", "KIT_PROPOSED", "QUOTE_SENT"].includes(x.status)).length },
          { key: "closed", label: "Closed", count: rows.filter((x) => ["APPROVED", "REJECTED", "DECLINED"].includes(x.status)).length }]} /></div>
        {data && list.length === 0 && <Empty art="check" title="Nothing here." />}
        {list.map((x) => (
          <button key={x.request_id} onClick={() => { setOpen(x.request_id); setErr(null); setEng(engs.data?.[0]?.employee_id ?? ""); }}
            className="w-full text-left grid grid-cols-[1fr_auto] md:grid-cols-[90px_1.3fr_1fr_140px_150px] items-center gap-x-4 gap-y-1 px-5 py-3.5 border-t border-line hover:bg-paper cursor-pointer">
            <span className="mono font-medium">{x.request_id}</span>
            <span className="min-w-0"><span className="block font-medium truncate">{x.name}</span><span className="block text-sm text-muted truncate">{x.address || "—"}</span></span>
            <span className="text-sm flex items-center gap-1.5"><MapPin size={14} aria-hidden />{num(x.distance_km)} km · {x.distance_km <= RADIUS ? "site visit" : "assistant"}</span>
            <span className="text-sm text-muted">{dayTime(x.created_at)}</span>
            <span className="justify-self-end"><StatusChip s={x.status} /></span>
          </button>))}
      </section>

      <Drawer open={adding} title="New request (phone or office)" onClose={closeNew}
        footer={made ? <Button variant="primary" onClick={closeNew}>Done</Button> :
          <Button variant="primary" loading={busy} disabled={!picked || nf.name.length < 3 || nf.phone.length < 8} onClick={register}>Register request</Button>}>
        {made ? (
          <div className="flex flex-col gap-4">
            <p className="text-lg font-semibold flex items-center gap-2"><CheckCircle2 className="text-ok" aria-hidden />Request {made.request_id} registered</p>
            <p>Give the client this tracking code. They follow every step at <span className="mono">/track</span>.</p>
            <p className="mono text-2xl tracking-wider rounded-lg bg-paper p-4 text-center">{made.tracking_code}</p>
            <p className="text-sm text-muted">It is now in the New tab: accept it to plan the visit or start the assistant.</p>
          </div>) : (
          <div className="flex flex-col gap-4">
            {err && <ErrorState error={err} />}
            <p className="text-sm text-muted">For a client who calls or comes to the office. The request follows the same path as the portal: acceptance, site study, automatic kit, technical approval, then the project.</p>
            <Field label="Client name" htmlFor="nn"><Input id="nn" value={nf.name} onChange={(e) => setNf({ ...nf, name: e.target.value })} /></Field>
            <Field label="Phone" htmlFor="np"><Input id="np" type="tel" placeholder="+216 22 333 444" value={nf.phone} onChange={(e) => setNf({ ...nf, phone: e.target.value })} /></Field>
            <Field label="Address" htmlFor="na"><Input id="na" value={nf.address} onChange={(e) => setNf({ ...nf, address: e.target.value })} /></Field>
            <Field label="Location" hint={picked ? `Pin at ${nf.lat.toFixed(4)}, ${nf.lon.toFixed(4)}` : "Click the map to place the pin."}>
              <MapView height={240} center={[nf.lat, nf.lon]} zoom={9} onPick={(lat, lon) => { setNf((x) => ({ ...x, lat, lon })); setPicked(true); }}
                points={[{ id: "pin", lat: nf.lat, lon: nf.lon, kind: "project", label: "Client home", selected: true }]} />
            </Field>
          </div>)}
      </Drawer>

      <Drawer open={!!r} title={r ? `Request ${r.request_id}` : ""} onClose={() => setOpen(null)}
        footer={r?.status === "SUBMITTED" && <>
          <Button variant="danger" disabled={reason.trim().length < 3} loading={busy} onClick={() => act(() => api(`/requests/${r.request_id}/reject`, { body: { note: reason } }), `${r.request_id} declined`)}>Decline</Button>
          <Button variant="primary" loading={busy} icon={<Check size={16} aria-hidden />}
            onClick={() => act(() => api(`/requests/${r.request_id}/accept`, { body: r.distance_km <= RADIUS ? { engineer_id: eng, visit_at: when } : {} }),
              r.distance_km <= RADIUS ? `Visit planned for ${r.request_id}` : `${r.request_id} sent to the assistant`)}>
            {r.distance_km <= RADIUS ? "Accept and plan the visit" : "Accept: send to the assistant"}</Button></>}>
        {r && (
          <div className="flex flex-col gap-5">
            {err && <ErrorState error={err} />}
            <div className="flex items-center justify-between"><div><p className="text-lg font-semibold">{r.name}</p>
              <p className="text-sm text-muted flex items-center gap-1.5"><Phone size={14} aria-hidden />{r.phone}</p></div><StatusChip s={r.status} /></div>
            <MapView height={200} center={[r.lat, r.lon]} zoom={11} points={[{ id: r.request_id, lat: r.lat, lon: r.lon, kind: "project", label: r.name, selected: true }]} />
            <div className={cx("rounded-lg p-3 text-sm", r.distance_km <= RADIUS ? "bg-brand-tint text-brand-ink" : "bg-risk-bg text-risk")}>
              <span className="font-semibold">{num(r.distance_km)} km from Sfax.</span> {r.distance_km <= RADIUS ? "A technical engineer visits the site." : "Beyond 100 km: the assistant collects the information and the technical manager answers for it."}</div>
            {r.status === "SUBMITTED" && r.distance_km <= RADIUS && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Technical engineer" htmlFor="eng"><Select id="eng" value={eng} onChange={(e) => setEng(e.target.value)}>
                  {(engs.data ?? []).map((e) => <option key={e.employee_id} value={e.employee_id}>{e.name}</option>)}</Select></Field>
                <Field label="Visit" htmlFor="when"><Input id="when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></Field>
              </div>)}
            {r.status === "SUBMITTED" && <Field label="Reason, if you decline" htmlFor="why"><Input id="why" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Outside our service area" /></Field>}
            {r.engineer_name && <p className="text-sm"><span className="text-muted">Engineer</span> {r.engineer_name}{r.visit_at && `, ${dayTime(r.visit_at)}`}</p>}
            {r.quote && <p className="text-sm rounded-lg bg-paper p-3"><span className="text-muted">Quotation</span> <span className="font-semibold">{num(r.quote.total_tnd)} TND</span>
              {r.financing ? <> · signed, {r.financing === "prosol" ? "PROSOL Elec" : r.financing === "bank" ? "bank loan" : "cash"}</> : r.status === "QUOTE_SENT" ? " · waiting for the client" : ""}</p>}
            {r.project_id && <Link to={`/pm/projects/${r.project_id}`} className="text-brand hover:underline">Open project {r.project_id}</Link>}
            <ol className="flex flex-col gap-2 border-t border-line pt-4">{r.events.map((e: any) => (
              <li key={e.id} className="text-sm"><span className="text-muted mono text-xs mr-2">{dayTime(e.ts)}</span>{e.text}</li>))}</ol>
          </div>)}
      </Drawer>
    </div>
  );
}

// ---------------------------------------------------------------- technical engineer: site visits + survey form
const EMPTY = { months: Array(12).fill(""), increase: "0", roof_type: "concrete", L: "", W: "", age: "", condition: "good", shading: "none",
  phase: "single", breaker: "", location: "", ownership: false, cin: false, steg: false };

export function Visits() {
  const { data, error, reload } = useFetch<any[]>("/visits");
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [sp] = useSearchParams();
  useEffect(() => { const o = sp.get("open"); if (o) setOpen(o); }, [sp]);
  const [f, setF] = useState<any>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const r = (data ?? []).find((x) => x.request_id === open);
  const upcoming = (data ?? []).filter((x) => x.status === "SURVEY_SCHEDULED");
  const set = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));
  const photo = async (kind: string, file?: File) => {
    if (!file || !r) return;
    const form = new FormData(); form.append("kind", kind); form.append("file", file);
    try { await api(`/visits/${r.request_id}/photo`, { form }); toast({ kind: "ok", title: `${kind} photo saved` }); reload(); } catch (e) { setErr(e as ApiError); }
  };
  const submit = async () => {
    setBusy(true); setErr(null);
    const info = { consumption: { monthly_kwh: f.months.map(Number), increase_pct: Number(f.increase) },
      property: { address: r.address, roof_type: f.roof_type, length_m: Number(f.L), width_m: Number(f.W), age_years: Number(f.age), condition: f.condition, shading: f.shading },
      electrical: { phase: f.phase, main_breaker_a: Number(f.breaker) }, preferences: { system: "grid", inverter_location: f.location },
      documents: { ownership: f.ownership, cin: f.cin, steg: f.steg } };
    try { const v = await api<any>(`/visits/${r.request_id}/submit`, { body: { info } }); toast({ kind: "ok", title: `Survey sent: ${v.kit?.kwp ?? "custom"} kWp proposed` }); setOpen(null); setF(EMPTY); reload(); }
    catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  };
  return (
    <div className="max-w-[1200px] flex flex-col gap-5">
      <PageHeader title="Site visits" context="Collect the 5 information blocks on site. The kit is sized automatically and sent to the technical manager." />
      {error && <ErrorState error={error} retry={reload} />}
      <StatStrip items={[
        { icon: <CalendarClock size={20} aria-hidden />, label: "Visits to do", value: data ? upcoming.length : "…" },
        { icon: <HardHat size={20} aria-hidden />, label: "Next visit", value: upcoming[0]?.visit_at ? day(upcoming[0].visit_at) : "—" },
        { icon: <ShieldCheck size={20} aria-hidden />, label: "Sent for review", value: data ? data.filter((x) => x.status === "KIT_PROPOSED").length : "…" },
        { icon: <CheckCircle2 size={20} aria-hidden />, label: "Became projects", value: data ? data.filter((x) => x.status === "APPROVED").length : "…" },
      ]} />
      <section className="panel">
        <CardHeader title="My visits" count={data?.length} />
        {data && data.length === 0 && <Empty art="truck" title="No visit assigned." />}
        {(data ?? []).map((x) => (
          <ListRow key={x.request_id} icon={<MapPin size={17} aria-hidden />} tone={x.status === "SURVEY_SCHEDULED" ? "brand" : "ok"}
            title={<button className="text-left hover:text-brand cursor-pointer" onClick={() => { setOpen(x.request_id); setErr(null); }}>{x.request_id} · {x.name}</button>}
            sub={`${x.address} · ${x.phone}`} right={<span className="flex flex-col items-end gap-1"><StatusChip s={x.status} /><span className="text-xs text-muted">{dayTime(x.visit_at)}</span></span>} />))}
      </section>
      <Drawer open={!!r} title={r ? `Survey ${r.request_id} · ${r.name}` : ""} onClose={() => setOpen(null)}
        footer={r?.status === "SURVEY_SCHEDULED" && <><span className="text-sm text-muted self-center">Checked by rules, then sized automatically.</span>
          <Button variant="primary" loading={busy} onClick={submit}>Send survey</Button></>}>
        {r && (r.status !== "SURVEY_SCHEDULED" ? <RequestInfo r={r} /> : (
          <div className="flex flex-col gap-5">
            {err && <ErrorState error={err} />}
            <fieldset><legend className="font-semibold mb-2">1 · Consumption (STEG bills, kWh per month, oldest first)</legend>
              <div className="grid grid-cols-6 gap-2">{f.months.map((v: string, k: number) => (
                <Input key={k} aria-label={`Month ${k + 1} kWh`} placeholder={`M${k + 1}`} inputMode="numeric" value={v} className="h-10 text-center mono"
                  onChange={(e) => { const mm = [...f.months]; mm[k] = e.target.value; set("months", mm); }} />))}</div>
              <div className="mt-2 w-40"><Field label="Expected increase (%)" htmlFor="inc"><Input id="inc" value={f.increase} onChange={(e) => set("increase", e.target.value)} /></Field></div></fieldset>
            <fieldset><legend className="font-semibold mb-2">2 · Property and roof</legend>
              <div className="grid grid-cols-3 gap-2">
                <Field label="Roof type" htmlFor="rt"><Select id="rt" value={f.roof_type} onChange={(e) => set("roof_type", e.target.value)}>{["concrete", "tile", "metal", "other"].map((o) => <option key={o}>{o}</option>)}</Select></Field>
                <Field label="Length (m)" htmlFor="rl"><Input id="rl" value={f.L} onChange={(e) => set("L", e.target.value)} /></Field>
                <Field label="Width (m)" htmlFor="rw"><Input id="rw" value={f.W} onChange={(e) => set("W", e.target.value)} /></Field>
                <Field label="Age (years)" htmlFor="ra"><Input id="ra" value={f.age} onChange={(e) => set("age", e.target.value)} /></Field>
                <Field label="Condition" htmlFor="rc"><Select id="rc" value={f.condition} onChange={(e) => set("condition", e.target.value)}>{["good", "fair", "poor"].map((o) => <option key={o}>{o}</option>)}</Select></Field>
                <Field label="Shading" htmlFor="rs"><Select id="rs" value={f.shading} onChange={(e) => set("shading", e.target.value)}>{["none", "partial", "heavy"].map((o) => <option key={o}>{o}</option>)}</Select></Field>
              </div></fieldset>
            <fieldset><legend className="font-semibold mb-2">3 · Electrical installation</legend>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Connection" htmlFor="ph"><Select id="ph" value={f.phase} onChange={(e) => set("phase", e.target.value)}><option value="single">Single-phase</option><option value="three">Three-phase</option></Select></Field>
                <Field label="Main breaker (A)" htmlFor="br"><Input id="br" value={f.breaker} onChange={(e) => set("breaker", e.target.value)} /></Field>
              </div></fieldset>
            <fieldset><legend className="font-semibold mb-2">4 · Preferences (grid-connected only)</legend>
              <Field label="Inverter location" htmlFor="il"><Input id="il" value={f.location} onChange={(e) => set("location", e.target.value)} placeholder="Garage wall" /></Field></fieldset>
            <fieldset><legend className="font-semibold mb-2">5 · Documents checked on site</legend>
              <div className="flex flex-wrap gap-4">{[["ownership", "Ownership or landlord authorisation"], ["cin", "National ID"], ["steg", "STEG / ANME / PROSOL documents"]].map(([k, l]) => (
                <label key={k} className="flex items-center gap-2 h-10 cursor-pointer"><input type="checkbox" className="w-4 h-4 accent-[var(--brand)]" checked={f[k]} onChange={(e) => set(k, e.target.checked)} />{l}</label>))}</div></fieldset>
            <fieldset><legend className="font-semibold mb-2">Photos</legend>
              <div className="flex flex-wrap gap-2">{["panel", "roof", "bill"].map((k) => (
                <label key={k} className="inline-flex items-center gap-2 h-10 px-3 rounded-lg border border-line-strong cursor-pointer hover:bg-paper">
                  <FileImage size={16} aria-hidden />{k === "panel" ? "Electrical panel" : k === "roof" ? "Roof" : "STEG bill"}
                  <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={(e) => photo(k, e.target.files?.[0])} /></label>))}</div>
              <p className="text-xs text-muted mt-1">{r.files.length} photo(s) saved.</p></fieldset>
          </div>))}
      </Drawer>
    </div>
  );
}

// ---------------------------------------------------------------- technical manager: reviews
export function Reviews() {
  const { data, error, reload } = useFetch<any[]>("/requests");
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [sp] = useSearchParams();
  useEffect(() => { const o = sp.get("open"); if (o) setOpen(o); }, [sp]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  useLiveRefresh(["notification"], reload);
  const queue = useMemo(() => (data ?? []).filter((x) => x.status === "KIT_PROPOSED"), [data]);
  const r = (data ?? []).find((x) => x.request_id === open);
  const act = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true); setErr(null);
    try { await fn(); toast({ kind: "ok", title: ok }); setOpen(null); setNote(""); reload(); } catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  };
  return (
    <div className="max-w-[1300px] flex flex-col gap-5">
      <PageHeader title="Technical reviews" context="Approve the automatically sized kit. For requests from the assistant you answer for the information collected online." />
      {error && <ErrorState error={error} retry={reload} />}
      <StatStrip items={[
        { icon: <ShieldCheck size={20} aria-hidden />, label: "Kits to review", value: data ? queue.length : "…", tone: queue.length ? "risk" : undefined },
        { icon: <Bot size={20} aria-hidden />, label: "From the assistant", value: data ? queue.filter((x) => x.channel === "chatbot").length : "…" },
        { icon: <HardHat size={20} aria-hidden />, label: "From site visits", value: data ? queue.filter((x) => x.channel === "survey").length : "…" },
        { icon: <CheckCircle2 size={20} aria-hidden />, label: "Approved so far", value: data ? (data ?? []).filter((x) => x.status === "APPROVED").length : "…" },
      ]} />
      <div className="grid gap-4 lg:grid-cols-2">
        {data && queue.length === 0 && <div className="panel lg:col-span-2"><Empty art="check" title="No kit waiting for review." /></div>}
        {queue.map((x) => (
          <button key={x.request_id} onClick={() => { setOpen(x.request_id); setErr(null); }} className="panel p-5 text-left hover:border-brand cursor-pointer">
            <div className="flex items-start justify-between gap-3">
              <div><p className="mono font-semibold">{x.request_id}</p><p className="font-medium">{x.name}</p><p className="text-sm text-muted">{x.address}</p></div>
              <Chip kind={x.channel === "chatbot" ? "risk" : "brand"}>{x.channel === "chatbot" ? "Assistant" : "Site visit"}</Chip>
            </div>
            {x.kit?.ok ? (
              <div className="grid grid-cols-3 gap-3 mt-4 text-sm">
                <div><p className="text-muted">System</p><p className="text-lg font-semibold">{x.kit.kwp} kWp</p></div>
                <div><p className="text-muted">Production</p><p className="font-semibold">{num(x.kit.production_kwh)} kWh/y</p></div>
                <div><p className="text-muted">Coverage</p><p className="font-semibold">{x.kit.coverage_pct}%</p></div>
              </div>) : <p className="mt-4 text-blocked text-sm">Custom design needed: {x.kit?.reasons?.slice(-1)[0]}</p>}
            <p className="mt-3 text-sm text-muted">{x.checks.filter((c: any) => c.method === "ai").length} AI checks · {x.files.length} photos · {x.engineer_name ?? "online assistant"}</p>
          </button>))}
      </div>
      <Drawer open={!!r} title={r ? `Review ${r.request_id} · ${r.name}` : ""} onClose={() => setOpen(null)}
        footer={r && <>
          <Button icon={<Undo2 size={16} aria-hidden />} disabled={note.trim().length < 3} loading={busy}
            onClick={() => act(() => api(`/requests/${r.request_id}/send-back`, { body: { note } }), `${r.request_id} sent back`)}>Ask for more</Button>
          <Button variant="success" icon={<Sparkles size={16} aria-hidden />} disabled={!r.kit?.ok} loading={busy}
            onClick={() => act(() => api(`/requests/${r.request_id}/approve`, { body: {} }), `${r.request_id} approved: quotation sent to the client`)}>Approve kit and send the quotation</Button></>}>
        {r && (
          <div className="flex flex-col gap-5">
            {err && <ErrorState error={err} />}
            {r.kit?.ok && <>
              <KitDiagram lines={r.kit.lines} template={r.kit.lines} checks={[{ code: "x", ok: true, message: "" }]} />
              <Reasons kind="ok" items={r.kit.reasons} />
              <ul className="grid grid-cols-2 gap-2">{Object.entries(r.kit.lines).map(([sku, q]: any) => (
                <li key={sku} className="flex items-center justify-between rounded-lg border border-line px-2 py-1.5"><PartTag sku={sku} size={24} /><span className="mono">× {q}</span></li>))}</ul>
            </>}
            <RequestInfo r={r} />
            <Field label="If more information is needed" htmlFor="note"><Input id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Send a photo of the meter" /></Field>
          </div>)}
      </Drawer>
    </div>
  );
}
