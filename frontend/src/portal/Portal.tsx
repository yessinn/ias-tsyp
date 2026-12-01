// Client portal (public): request an installation, then follow it with a tracking code.
import { ArrowRight, Bot, Check, Printer, CalendarClock, ClipboardCheck, HardHat, Home, Paperclip, PackageCheck, Send, Sun, Truck, Wrench } from "lucide-react";
import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { LangSwitch } from "../lib/i18n";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError } from "../lib/api";
import { dayTime, num } from "../lib/format";
import { Button, cx, ErrorState, Field, Input } from "../ui";
import MapView from "../ui/MapView";
import Scene from "./Scene";

/** Bot text with clickable web links. */
function Linked({ text }: { text: string }) {
  return <>{text.split(/(https?:\/\/\S+)/).map((p, i) => /^https?:\/\//.test(p)
    ? <a key={i} href={p} target="_blank" rel="noopener noreferrer" className="text-brand font-medium underline whitespace-nowrap" data-i18n="off">{p.replace(/\/#?$/, "")}</a>
    : p)}</>;
}

function PortalShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper">
      <header className="bg-surface shadow-[0_1px_0_var(--line)]">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center gap-3">
          <img src="/gpc-mark.png" alt="" className="h-9" />
          <div className="leading-none"><p className="font-semibold text-md">Green Power Company</p><p className="text-xs text-muted mt-1">Solar installations, Sfax</p></div>
          <Link to="/track" className="ml-auto text-sm text-brand hover:underline">Track my request</Link>
          <LangSwitch />
        </div>
      </header>
      <main className="max-w-5xl mx-auto px-4 py-8">{children}</main>
      <footer className="max-w-5xl mx-auto px-4 pb-8 text-xs text-muted">© 2026 Green Power Company · Your data is used only to study and install your solar system.</footer>
    </div>
  );
}

export function RequestPage() {
  const nav = useNavigate();
  const [f, setF] = useState({ name: "", phone: "", address: "", lat: 34.7406, lon: 10.7603 });
  const [picked, setPicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { const r = await api<any>("/public/requests", { body: f }); nav(`/track/${r.tracking_code}?new=1`); }
    catch (x) { setErr(x as ApiError); } finally { setBusy(false); }
  };
  return (
    <PortalShell>
      <div className="grid lg:grid-cols-[1fr_1.1fr] gap-8 items-start">
        <div>
          <h1 className="text-xl tracking-tight">Request a solar installation</h1>
          <p className="text-muted mt-2 max-w-[48ch]">Tell us who you are and where your home is. We review every request, then either visit you (up to 100 km from Sfax) or our assistant collects the details online.</p>
          <ol className="mt-6 space-y-3">
            {[["Send your request", "Name, phone and location: 1 minute."], ["Site study", "Our engineers visit, or our assistant asks a few questions."],
              ["Your system", "We size it from your STEG bills and roof."], ["Installation", "Follow every step with your tracking code."]].map(([t, d], i) => (
              <li key={t} className="flex gap-3"><span className="w-8 h-8 shrink-0 rounded-full bg-brand text-white grid place-items-center font-semibold">{i + 1}</span>
                <span><span className="block font-medium">{t}</span><span className="text-sm text-muted">{d}</span></span></li>))}
          </ol>
        </div>
        <form onSubmit={submit} className="panel rounded-2xl p-6 flex flex-col gap-4" aria-label="Installation request">
          {err && <ErrorState error={err} />}
          <Field label="Full name" htmlFor="rn"><Input id="rn" required minLength={3} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="h-11" /></Field>
          <Field label="Phone number" htmlFor="rp" hint="We call you to confirm the visit."><Input id="rp" required type="tel" placeholder="+216 22 333 444" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} className="h-11" /></Field>
          <Field label="Address" htmlFor="ra"><Input id="ra" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} className="h-11" /></Field>
          <Field label="Location of the home" hint={picked ? `Pin at ${f.lat.toFixed(4)}, ${f.lon.toFixed(4)}` : "Click the map to place the pin on your home."}>
            <MapView height={240} center={[f.lat, f.lon]} zoom={9} onPick={(lat, lon) => { setF((x) => ({ ...x, lat, lon })); setPicked(true); }}
              points={[{ id: "pin", lat: f.lat, lon: f.lon, kind: "project", label: "Your home", selected: true }]} />
          </Field>
          <Button type="submit" variant="primary" size="lg" loading={busy} disabled={!picked || f.name.length < 3 || f.phone.length < 8} icon={<Send size={16} aria-hidden />}>Send my request</Button>
        </form>
      </div>
    </PortalShell>
  );
}

export function TrackLookup() {
  const nav = useNavigate();
  const [code, setCode] = useState("");
  return (
    <PortalShell>
      <form onSubmit={(e) => { e.preventDefault(); if (code.trim()) nav(`/track/${code.trim().toUpperCase()}`); }} className="panel rounded-2xl p-6 max-w-md mx-auto">
        <h1 className="text-xl">Track my request</h1>
        <p className="text-muted mt-1 mb-4">Enter the tracking code you received.</p>
        <Field label="Tracking code" htmlFor="tc"><Input id="tc" className="h-12 mono text-md uppercase" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
        <Button type="submit" variant="primary" size="lg" className="w-full mt-4" icon={<ArrowRight size={16} aria-hidden />}>Follow my installation</Button>
        <p className="text-sm text-muted mt-4">No request yet? <Link to="/request" className="text-brand hover:underline">Request an installation</Link></p>
      </form>
    </PortalShell>
  );
}

const MILESTONES: { at: number; label: string; icon: ReactNode }[] = [
  { at: 15, label: "Request", icon: <ClipboardCheck size={16} aria-hidden /> },
  { at: 25, label: "Site study", icon: <HardHat size={16} aria-hidden /> },
  { at: 40, label: "Design", icon: <Wrench size={16} aria-hidden /> },
  { at: 47, label: "Planning", icon: <CalendarClock size={16} aria-hidden /> },
  { at: 55, label: "Warehouse", icon: <PackageCheck size={16} aria-hidden /> },
  { at: 80, label: "On the way", icon: <Truck size={16} aria-hidden /> },
  { at: 88, label: "Installation", icon: <Home size={16} aria-hidden /> },
  { at: 100, label: "Running", icon: <Sun size={16} aria-hidden /> },
];

function Chat({ code, chat, onUpdate }: { code: string; chat: any[]; onUpdate: (v: any) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [chat.length]);
  const send = async (file?: File) => {
    if (!text.trim() && !file) return;
    const form = new FormData(); form.append("text", text); if (file) form.append("file", file);
    setBusy(true); setErr(null);
    try { onUpdate(await api(`/public/requests/${code}/chat`, { form })); setText(""); }
    catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  };
  return (
    <section className="panel rounded-2xl flex flex-col h-[520px]" aria-label="Assistant">
      <div className="flex items-center gap-3 px-5 h-16 border-b border-line">
        <span className="w-9 h-9 rounded-full bg-brand text-white grid place-items-center"><Bot size={18} aria-hidden /></span>
        <div><p className="font-semibold">GPCOps assistant</p><p className="text-xs text-muted">Checks your documents as you send them</p></div>
      </div>
      <div className="flex-1 overflow-auto px-4 py-4 flex flex-col gap-2.5" aria-live="polite">
        {chat.map((c) => (
          <div key={c.id} className={cx("max-w-[85%] rounded-2xl px-4 py-2.5 text-sm", c.sender === "bot" ? "bg-paper self-start rounded-bl-md" : "bg-brand text-white self-end rounded-br-md")}>
            {c.file ? <img src={`/api/public/requests/${code}/files/${c.file}`} alt="Photo sent" onLoad={() => end.current?.scrollIntoView({ block: "nearest" })}
                className="block max-h-56 max-w-full rounded-xl bg-white" />
              : c.sender === "bot" ? <Linked text={c.text} /> : <span data-i18n="off">{c.text}</span>}</div>))}
        {busy && <div className="bg-paper self-start rounded-2xl px-4 py-2.5 text-sm text-muted">Checking…</div>}
        <div ref={end} />
      </div>
      {err && <div className="px-4"><ErrorState error={err} /></div>}
      <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex items-center gap-2 p-3 border-t border-line">
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) send(f); e.target.value = ""; }} />
        <Button type="button" variant="ghost" aria-label="Attach a photo" onClick={() => fileRef.current?.click()} icon={<Paperclip size={18} aria-hidden />} />
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your answer…" className="flex-1 h-11" aria-label="Your answer" />
        <Button type="submit" variant="primary" loading={busy} aria-label="Send" icon={<Send size={16} aria-hidden />} />
      </form>
    </section>
  );
}

export function TrackPage() {
  const { code = "" } = useParams();
  const [v, setV] = useState<any>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const isNew = new URLSearchParams(location.search).get("new");
  const load = () => api(`/public/requests/${code}`).then(setV).catch(setErr);
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [code]);
  if (err) return <PortalShell><ErrorState error={err} /></PortalShell>;
  if (!v) return <PortalShell><div className="skeleton h-80" /></PortalShell>;
  const next = MILESTONES.find((x) => x.at > v.progress);
  return (
    <PortalShell>
      {isNew && <div className="panel rounded-2xl p-4 mb-5 bg-ok-bg border-ok/30 text-ok font-medium">Request sent. Keep your tracking code: <span className="mono">{v.tracking_code}</span></div>}
      <div className="grid lg:grid-cols-[1.25fr_1fr] gap-6 items-start">
        <div className="flex flex-col gap-6">
          <section className="panel rounded-2xl overflow-hidden" aria-label="Progress">
            <div className="bg-brand-tint"><Scene scene={v.scene} /></div>
            <div className="p-6">
              <p className="text-sm text-muted">Hello {v.first_name} · request <span className="mono">{v.request_id}</span>{v.project_id && <> · project <span className="mono">{v.project_id}</span></>}</p>
              <h1 className="text-xl mt-1">{v.label}</h1>
              {v.status === "SURVEY_SCHEDULED" && v.visit_at && <p className="mt-1 text-brand font-medium">Engineer {v.engineer} visits you on {dayTime(v.visit_at)}.</p>}
              {v.kwp && <p className="mt-1 text-muted">Your system: <span className="text-ink font-medium">{v.kwp} kWp</span>, about {Number(v.production_kwh).toLocaleString("fr-FR")} kWh a year ({v.coverage_pct}% of your use).</p>}
              <div className="mt-5" role="progressbar" aria-valuenow={v.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Installation progress">
                <div className="flex items-end justify-between mb-2"><span className="text-3xl font-semibold tabular-nums">{v.progress}%</span>
                  {next && <span className="text-sm text-muted">Next: {next.label}</span>}</div>
                <div className="relative h-3 rounded-full bg-line overflow-hidden">
                  <div className="absolute inset-y-0 left-0 rounded-full bg-brand" style={{ width: `${v.progress}%`, transition: "width 800ms cubic-bezier(.2,.8,.2,1)" }} />
                </div>
                <ol className="grid grid-cols-4 sm:grid-cols-8 gap-2 mt-4">
                  {MILESTONES.map((m) => (
                    <li key={m.label} className={cx("flex flex-col items-center text-center gap-1 text-xs", v.progress >= m.at ? "text-brand" : "text-muted")}>
                      <span className={cx("w-8 h-8 rounded-full grid place-items-center", v.progress >= m.at ? "bg-brand text-white" : "bg-paper border border-line")}>{m.icon}</span>{m.label}</li>))}
                </ol>
              </div>
            </div>
          </section>
          {v.quote && v.status === "QUOTE_SENT" && <QuoteCard code={code} v={v} onUpdate={setV} />}
          {v.quote && v.signed_at && <QuoteSummary v={v} />}
          {v.status !== "CHATBOT" && v.status !== "REJECTED" && <Messages code={code} v={v} onUpdate={setV} />}
          <section className="panel rounded-2xl p-6" aria-label="Updates">
            <h2 className="font-semibold mb-3">Updates</h2>
            <ol className="flex flex-col gap-3">{[...v.events].reverse().map((e: any, i: number) => (
              <li key={i} className="flex gap-3"><span className={cx("w-2.5 h-2.5 rounded-full mt-1.5 shrink-0", i === 0 ? "bg-brand" : "bg-line-strong")} />
                <span><span className="block">{e.text}</span><span className="text-xs text-muted">{dayTime(e.ts)}</span></span></li>))}</ol>
          </section>
        </div>
        {v.channel === "chatbot" && (v.status === "CHATBOT" || v.chat.length > 0)
          ? <Chat code={code} chat={v.chat} onUpdate={setV} />
          : (
            <aside className="panel rounded-2xl p-6" aria-label="Your request">
              <h2 className="font-semibold">What happens next</h2>
              <p className="text-muted mt-2">{v.status === "SUBMITTED" ? "Our project manager reviews your request. Within 100 km of Sfax our engineers visit you; further away, our online assistant collects the details." :
                v.status === "SURVEY_SCHEDULED" ? "Our technical engineers will check your roof, your electrical panel and your STEG bills. Please have your last 12 STEG bills ready." :
                  v.status === "QUOTE_SENT" ? "Review your quotation, choose how to pay and sign it with your name to start your project." :
                  v.status === "DECLINED" ? "You declined the quotation. Contact us if you change your mind." :
                  v.project_id ? "Your installation is planned. This page updates at every step." : "Our technical manager reviews your system design."}</p>
              <p className="mt-4 text-sm text-muted">Tracking code</p><p className="mono text-lg">{v.tracking_code}</p>
              {v.admin_file && <div className="mt-5 border-t border-line pt-4">
                <h3 className="font-semibold mb-2">Your STEG file</h3>
                <ol className="flex flex-col gap-2">{v.admin_file.map((a: any) => (
                  <li key={a.label} className="flex items-start gap-2 text-sm">
                    <span className={cx("w-5 h-5 rounded-full grid place-items-center shrink-0 mt-0.5", a.done_at ? "bg-ok text-white" : "border border-line-strong")}>{a.done_at && <Check size={12} aria-hidden />}</span>
                    <span><span className={a.done_at ? "" : "text-muted"}>{a.label}</span>{a.done_at && <span className="block text-xs text-muted">{dayTime(a.done_at)}</span>}</span></li>))}</ol>
              </div>}
            </aside>)}
      </div>
    </PortalShell>
  );
}

const FIN: [string, string, string][] = [
  ["cash", "Cash", "Deposit at signature, the rest after the STEG reception."],
  ["bank", "Bank loan", "Your bank pays GPC once the loan is approved."],
  ["prosol", "PROSOL Elec", "ANME subsidy deducted; deposit at signature."],
];

/** The quotation: price, savings, payback, way to pay, and signature (full name) to accept it and the contract. */
function QuoteCard({ code, v, onUpdate }: { code: string; v: any; onUpdate: (x: any) => void }) {
  const q = v.quote;
  const [fin, setFin] = useState("prosol");
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [showLines, setShowLines] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const o = q.options[fin];
  const send = async (path: string, body: any) => {
    setBusy(true); setErr(null);
    try { onUpdate(await api(`/public/requests/${code}/quote/${path}`, { body })); } catch (x) { setErr(x as ApiError); } finally { setBusy(false); }
  };
  return (
    <section className="panel rounded-2xl p-6 print:shadow-none" aria-label="Your quotation">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="text-lg font-semibold">Your quotation</h2>
          <p className="text-sm text-muted">{`${q.kwp} kWp grid-connected system · valid ${q.valid_days} days`}</p></div>
        <Button className="no-print" onClick={() => window.print()} icon={<Printer size={16} aria-hidden />}>Print / PDF</Button>
      </div>
      <div className="grid grid-cols-3 gap-3 mt-5">
        <div className="rounded-xl bg-paper p-3"><p className="text-xs text-muted">Total incl. VAT</p><p className="text-xl font-semibold tabular-nums">{`${num(q.total_tnd)} TND`}</p></div>
        <div className="rounded-xl bg-ok-bg p-3"><p className="text-xs text-muted">Savings per year</p><p className="text-xl font-semibold text-ok tabular-nums">{num(q.savings_tnd_year)} TND</p></div>
        <div className="rounded-xl bg-brand-tint p-3"><p className="text-xs text-muted">Payback</p><p className="text-xl font-semibold text-brand tabular-nums">{`${num(o.payback_years, 1)} years`}</p></div>
      </div>
      <dl className="mt-5 grid grid-cols-[1fr_auto] gap-y-1.5 text-sm">
        <dt>{`Equipment (${q.lines.length} items)`}</dt><dd className="tabular-nums text-right">{num(q.equipment_tnd)} TND</dd>
        <dt>Installation</dt><dd className="tabular-nums text-right">{num(q.labour_tnd)} TND</dd>
        <dt>STEG file, reception and meter</dt><dd className="tabular-nums text-right">{num(q.admin_tnd)} TND</dd>
        <dt className="text-muted">{`VAT ${num(q.vat_pct)}%`}</dt><dd className="tabular-nums text-right text-muted">{num(q.vat_tnd)} TND</dd>
        <dt className="font-semibold border-t border-line pt-1.5">Total incl. VAT</dt><dd className="font-semibold tabular-nums text-right border-t border-line pt-1.5">{num(q.total_tnd)} TND</dd>
      </dl>
      <button type="button" onClick={() => setShowLines(!showLines)} className="mt-2 text-sm text-brand hover:underline cursor-pointer no-print">{showLines ? "Hide the equipment list" : "Show the equipment list"}</button>
      {(showLines) && <table className="w-full text-sm mt-2"><tbody>{q.lines.map((l: any) => (
        <tr key={l.sku} className="border-t border-line"><td className="py-1.5 pr-2"><span className="mono">{l.sku}</span> <span className="text-muted">{l.name}</span></td>
          <td className="text-right tabular-nums">{l.qty} × {num(l.unit_tnd)}</td><td className="text-right tabular-nums pl-3">{num(l.total_tnd)} TND</td></tr>))}</tbody></table>}
      <p className="mt-4 text-sm text-muted">{`About ${num(q.production_kwh)} kWh a year at ${q.tariff_tnd_kwh} TND/kWh: about ${num(q.lifetime_savings_tnd)} TND saved over 25 years.`}</p>

      <fieldset className="mt-6 no-print">
        <legend className="font-semibold mb-2">How will you pay?</legend>
        <div className="grid sm:grid-cols-3 gap-2">{FIN.map(([k, label, hint]) => {
          const x = q.options[k];
          return (
            <label key={k} className={cx("rounded-xl border p-3 cursor-pointer flex flex-col gap-1", fin === k ? "border-brand bg-brand-tint" : "border-line hover:bg-paper")}>
              <span className="flex items-center gap-2 font-medium"><input type="radio" name="fin" checked={fin === k} onChange={() => setFin(k)} />{label}</span>
              <span className="text-xs text-muted">{hint}</span>
              <span className="text-sm tabular-nums">{x.subsidy_tnd > 0 && <span className="block text-ok">{`− ${num(x.subsidy_tnd)} TND subsidy`}</span>}
                <span className="block">{`You pay ${num(x.net_tnd)} TND`}</span>{x.deposit_pct < 100 && <span className="block text-muted">{`deposit ${num(x.deposit_tnd)} TND (${x.deposit_pct}%)`}</span>}</span>
            </label>);
        })}</div>
      </fieldset>

      {err && <div className="mt-4"><ErrorState error={err} /></div>}
      {!declining ? (
        <div className="mt-6 flex flex-col gap-3 no-print">
          <Field label="Sign with your full name" htmlFor="sig" hint={`Type it as on your request: ${v.full_name}`}>
            <Input id="sig" value={name} onChange={(e) => setName(e.target.value)} className="h-11" autoComplete="name" /></Field>
          <label className="flex items-start gap-2 text-sm cursor-pointer"><input type="checkbox" className="w-4 h-4 mt-0.5" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            I accept this quotation and the installation contract. GPC prepares my STEG file and plans the installation.</label>
          <div className="flex flex-wrap gap-3 justify-between">
            <button type="button" onClick={() => setDeclining(true)} className="text-sm text-muted hover:text-ink underline cursor-pointer">Decline the quotation</button>
            <Button variant="success" size="lg" loading={busy} disabled={!agree || name.trim().length < 3} icon={<Check size={17} aria-hidden />}
              onClick={() => send("accept", { financing: fin, signed_name: name })}>Accept and sign</Button>
          </div>
        </div>) : (
        <div className="mt-6 flex flex-col gap-3 no-print">
          <Field label="Why? (optional)" htmlFor="dr"><Input id="dr" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="flex gap-3 justify-end"><Button onClick={() => setDeclining(false)}>Back</Button>
            <Button variant="danger" loading={busy} onClick={() => send("decline", { reason })}>Decline</Button></div>
        </div>)}
    </section>
  );
}

function QuoteSummary({ v }: { v: any }) {
  const q = v.quote, o = q.options[v.financing];
  const label = FIN.find((f) => f[0] === v.financing)?.[1];
  return (
    <section className="panel rounded-2xl p-6" aria-label="Your contract">
      <h2 className="font-semibold">Your contract</h2>
      <p className="text-sm text-muted mt-1">Signed {dayTime(v.signed_at)} · <span>{label}</span></p>
      <div className="grid grid-cols-3 gap-3 mt-4 text-sm">
        <div><p className="text-muted">You pay</p><p className="font-semibold tabular-nums">{num(o.net_tnd)} TND</p></div>
        <div><p className="text-muted">Savings per year</p><p className="font-semibold tabular-nums">{num(q.savings_tnd_year)} TND</p></div>
        <div><p className="text-muted">Payback</p><p className="font-semibold tabular-nums">{`${num(o.payback_years, 1)} years`}</p></div>
      </div>
    </section>
  );
}

/** Proposed installation date (accept or ask for another) and messages with GPC; the assistant answers first. */
function Messages({ code, v, onUpdate }: { code: string; v: any; onUpdate: (x: any) => void }) {
  const [text, setText] = useState("");
  const [other, setOther] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [v.messages.length]);
  const post = async (path: string, body: any) => {
    setBusy(true); setErr(null);
    try { onUpdate(await api(`/public/requests/${code}/${path}`, { body })); setText(""); setOther(false); } catch (x) { setErr(x as ApiError); } finally { setBusy(false); }
  };
  return (
    <section className="panel rounded-2xl p-6" aria-label="Messages">
      {v.proposed_date && v.client_date === "proposed" && (
        <div className="rounded-xl bg-brand-tint p-4 mb-5">
          <p className="text-sm text-muted">Proposed installation date</p>
          <p className="text-xl font-semibold">{dayTime(v.proposed_date).split(",")[0]}</p>
          {!other ? <div className="flex flex-wrap gap-3 mt-3">
            <Button variant="success" loading={busy} icon={<Check size={16} aria-hidden />} onClick={() => post("date", { accept: true })}>Accept this date</Button>
            <Button onClick={() => setOther(true)}>Propose another date</Button></div>
            : <div className="flex flex-col gap-2 mt-3">
              <Field label="Which day and time suit you?" htmlFor="od"><Input id="od" value={text} onChange={(e) => setText(e.target.value)} placeholder="Tuesday afternoon" /></Field>
              <div className="flex gap-2 justify-end"><Button onClick={() => setOther(false)}>Back</Button>
                <Button variant="primary" loading={busy} disabled={text.trim().length < 3} onClick={() => post("date", { accept: false, text })}>Send</Button></div></div>}
        </div>)}
      {v.client_date === "accepted" && v.launch_date && <p className="mb-4 text-ok font-medium">{`Installation date confirmed: ${dayTime(v.launch_date).split(",")[0]}`}</p>}
      {v.client_date === "other" && <p className="mb-4 text-muted">Your request for another date was sent. We answer here.</p>}
      <h2 className="font-semibold mb-3">Messages</h2>
      <ol className="flex flex-col gap-2 max-h-80 overflow-auto">
        {v.messages.length === 0 && <li className="text-sm text-muted">Ask us anything about your installation: the steps, documents, timing or your status.</li>}
        {v.messages.map((x: any) => (
          <li key={x.id} className={cx("max-w-[85%] rounded-2xl px-4 py-2.5 text-sm", x.sender === "client" ? "bg-brand text-white self-end rounded-br-md" : "bg-paper self-start rounded-bl-md")}>
            <span className="block text-xs opacity-70">{x.sender === "client" ? "You" : x.sender === "assistant" ? "GPCOps assistant" : "GPC advisor"} · {dayTime(x.ts)}</span>
            {x.sender === "client" ? <span data-i18n="off">{x.text}</span> : x.sender === "pm" ? <span data-i18n="off">{x.text}</span> : x.text}</li>))}
        <li ref={end} aria-hidden />
      </ol>
      {err && <div className="mt-3"><ErrorState error={err} /></div>}
      {!other && <form className="flex gap-2 mt-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) post("messages", { text }); }}>
        <Input aria-label="Your message" placeholder="Type your message…" value={text} onChange={(e) => setText(e.target.value)} className="h-11" />
        <Button type="submit" variant="primary" loading={busy} disabled={!text.trim()} icon={<Send size={16} aria-hidden />} aria-label="Send" />
      </form>}
    </section>
  );
}
