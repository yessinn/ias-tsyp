// Project card detail: one primary action from the state machine, kit check, carts, dispatch, photos, timeline.
import { ArrowLeft, Camera, OctagonX } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError, photoUrl } from "../../lib/api";
import { STATE_LABEL } from "../../lib/domain";
import { day, dayTime, dayYear, isoDay, num, payMethod, tnd } from "../../lib/format";
import { useLiveRefresh } from "../../lib/live";
import { useFetch } from "../../lib/useFetch";
import { ProgressRing } from "../../ui/dash";
import KitDiagram from "../../parts/KitDiagram";
import { PartTag } from "../../parts/PartIcon";
import {
  BoxSwatch, Button, Chip, Dialog, Empty, ErrorState, Facts, Field, Input, Panel, Reasons, Stepper,
  useToast, WarehouseChip,
} from "../../ui";
import { now, nowMs } from "../../lib/clock";

const MAIN_STEPS = ["NEW", "DATE_PROPOSED", "ACCEPTED", "STOCK_REQUESTED", "PARTIAL_PICKED", "MERGED", "DISPATCH_APPROVED",
  "LOADED", "ON_SITE", "INSTALLED", "DONE", "AFTER_SALES", "ARCHIVED"];

export default function ProjectDetail() {
  const { pid } = useParams();
  const { data: p, error, loading, reload } = useFetch<any>(`/projects/${pid}`);
  const tpl = useFetch<any>("/templates");
  const toast = useToast();
  const nav = useNavigate();
  const [dlg, setDlg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actErr, setActErr] = useState<ApiError | null>(null);
  const [date, setDate] = useState("");
  const [inc, setInc] = useState({ type: "", description: "" });
  useLiveRefresh(["project"], reload);

  if (error) return <ErrorState error={error} retry={reload} />;
  if (loading || !p) return <div className="space-y-4"><div className="skeleton h-10 w-80" /><div className="skeleton h-64" /></div>;

  const run = async (action: string, body: any = {}) => {
    setBusy(true);
    setActErr(null);
    try {
      const r = await api<any>(`/projects/${pid}/actions/${action}`, { body });
      toast({ kind: "ok", title: `${pid}: ${STATE_LABEL[r.state]}`, body: r.event });
      setDlg(null);
      reload();
    } catch (e) {
      setActErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  };
  const actions: { action: string; label: string }[] = p.actions.filter((a: any) => a.action !== "raise_incident");
  const primary = actions.find((a) => a.action !== "propose_date") ?? actions[0];
  const proposal = p.dispatches.find((d: any) => d.status === "proposed");
  const trip = p.dispatches.find((d: any) => ["approved", "done"].includes(d.status));
  const canIncident = p.actions.some((a: any) => a.action === "raise_incident");

  const onPrimary = () => {
    if (!primary) return;
    if (primary.action === "propose_date") { setDate(p.launch_date ?? isoDay(new Date(nowMs() + 5 * 864e5))); setDlg("date"); }
    else if (primary.action === "final_check") setDlg("final");
    else if (primary.action === "archive") setDlg("archive");
    else if (primary.action === "approve_dispatch") nav("/pm/dispatch?day=" + (proposal?.date ?? p.launch_date));
    else run(primary.action);
  };
  const primaryLabel = primary?.action === "approve_dispatch" ? (proposal ? "Review dispatch proposal" : "Plan dispatch") : primary?.label;
  const idx = MAIN_STEPS.indexOf(p.state);
  const evAt = (s: string) => [...p.events].reverse().find((e: any) => e.to_state === s)?.ts;

  return (
    <div className="max-w-[1400px]">
      <Link to="/pm" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink mb-3"><ArrowLeft size={14} aria-hidden />Today</Link>
      <PlanningStatus pid={p.project_id} state={p.state} />
      <section className="panel p-5 mb-5" aria-label={`Project ${p.project_id}`}>
        <div className="flex flex-wrap items-center gap-5">
          <ProgressRing value={p.progress_pct} size={76} stroke={7} label={`${p.progress_pct}% done`} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl tracking-tight"><span className="mono">{p.project_id}</span> <span className="font-normal">{p.client_name}</span></h1>
              <Chip kind="brand">{STATE_LABEL[p.state]}</Chip>
              {p.ticket_id && <Chip kind="blocked">Ticket {p.ticket_id}</Chip>}
              {p.steg_status !== "approved" && <Chip kind="risk">STEG pending</Chip>}
            </div>
            <p className="text-muted mt-1">{p.town} · {p.kwp} kWp · since {dayTime(p.state_since)}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {actions.some((a) => a.action === "propose_date") && primary?.action !== "propose_date" &&
              <Button onClick={() => { setDate(p.launch_date ?? ""); setDlg("date"); }}>Delay</Button>}
            {canIncident && <Button icon={<OctagonX size={15} className="text-blocked" aria-hidden />} onClick={() => setDlg("incident")}>Raise incident</Button>}
            {primary && <Button variant="primary" size="lg" onClick={onPrimary} loading={busy && !dlg}>{primaryLabel}</Button>}
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-px bg-line rounded-lg overflow-hidden mt-5 border border-line">
          {([["Launch", p.launch_date ? day(p.launch_date) : "Not proposed"], ["Requested", day(p.requested_date)],
            ["Payment", `${p.payment_pct}% paid (validated)`], ["Contract", tnd(p.contract_value_tnd)],
            ["Kit", `${num(p.weight_kg)} kg · ${num(p.km)} km`],
            p.warranty_end ? ["Warranty", `until ${dayYear(p.warranty_end)}`] : ["Box colour", p.box_color ? <BoxSwatch color={p.box_color} /> : "At merge"]] as [string, any][]).map(([k, v]) => (
            <div key={k} className="bg-surface px-4 py-3 min-w-0"><p className="text-xs text-muted">{k}</p><div className="font-medium truncate">{v}</div></div>))}
        </div>
        <div className="mt-5 overflow-x-auto">
          <Stepper steps={MAIN_STEPS.slice(0, 11).map((s, i) => ({ label: STATE_LABEL[s], done: i < idx || (i === idx && i === 10),
            current: i === idx, detail: evAt(s) ? dayTime(evAt(s)) : undefined }))} />
        </div>
      </section>
      {actErr && !dlg && <div className="mb-4"><ErrorState error={actErr} /></div>}

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <div className="flex flex-col gap-4 min-w-0">
          <Panel title="Materials and kit check" id="pd-kit" bodyClass="p-0"
            action={p.compat.ok ? <Chip kind="ok">Compatible</Chip> : <Chip kind="blocked">Not compatible</Chip>}>
            <div className="p-4 border-b border-line">
              <KitDiagram lines={Object.fromEntries(p.lines.map((l: any) => [l.sku, l.qty]))} checks={p.compat.checks}
                template={tpl.data?.templates?.[p.template_id] ? Object.fromEntries(tpl.data.templates[p.template_id].map((l: any) => [l.sku, l.qty])) : undefined} />
            </div>
            {!p.compat.ok && <div className="px-4 py-3 border-b border-line"><Reasons items={p.compat.reasons} /></div>}
            <details className="border-b border-line group">
              <summary className="cursor-pointer px-4 h-11 flex items-center text-sm font-medium hover:bg-paper">Parts list ({p.lines.length} lines)</summary>
              <table className="w-full text-sm">
                <thead><tr className="border-y border-line text-muted"><th className="text-left font-medium h-9 px-4">Part</th>
                  <th className="text-left font-medium px-3">Item</th><th className="px-3 text-left font-medium">Warehouse</th><th className="text-right font-medium px-4">Qty</th></tr></thead>
                <tbody>{p.lines.map((l: any) => (
                  <tr key={l.sku} className="border-b border-line last:border-0 h-10"><td className="px-4 py-1"><PartTag sku={l.sku} size={24} /></td><td className="px-3">{l.name}</td>
                    <td className="px-3"><WarehouseChip wh={l.warehouse} /></td><td className="px-4 text-right mono">{l.qty}</td></tr>))}</tbody>
              </table>
            </details>
            <details>
              <summary className="cursor-pointer px-4 h-11 flex items-center text-sm font-medium hover:bg-paper">Check details (M1)</summary>
              <div className="px-4 pb-4"><Reasons kind="ok" items={p.compat.checks.filter((c: any) => c.ok).map((c: any) => c.message)} /></div>
            </details>
          </Panel>

          <Panel title="Timeline" id="pd-timeline" bodyClass="p-0">
            <ol>{[...p.events].reverse().map((e: any) => (
              <li key={e.id} className="grid grid-cols-[120px_1fr] gap-3 px-4 py-2.5 border-b border-line last:border-0">
                <time className="mono text-xs text-muted pt-0.5">{dayTime(e.ts)}</time>
                <div><p className="text-sm">{e.to_state ? <span className="font-medium">{STATE_LABEL[e.to_state]}</span> : <span className="font-medium capitalize">{e.type.replace(/_/g, " ")}</span>}
                  <span className="text-muted"> by {e.user_name}</span></p>
                  {e.detail && <p className="text-sm text-muted">{e.detail}</p>}</div>
              </li>))}</ol>
          </Panel>
        </div>

        <div className="flex flex-col gap-4 min-w-0">
          <AdminFile pid={p.project_id} onChange={reload} />
          <Payments pid={p.project_id} contract={p.contract_value_tnd} onChange={reload} />
          {p.request_id && <Conversation rid={p.request_id} state={p.state} onChange={reload} />}
          {p.delivery_notes?.length > 0 && (
            <Panel title="Delivery notes" id="pd-bl">
              <ul className="flex flex-col gap-2 text-sm">{p.delivery_notes.map((b: any) => (
                <li key={b.number} className="flex items-center justify-between gap-2">
                  <a href={`/delivery/${b.number}`} target="_blank" rel="noreferrer" className="mono text-brand hover:underline">{b.number}</a>
                  {b.confirmed_at ? <Chip kind="ok">{`Delivered · ${b.received_by}`}</Chip> : <Chip kind="risk">Not delivered yet</Chip>}</li>))}</ul>
            </Panel>)}
          <Panel title="Warehouse carts" id="pd-carts" bodyClass="p-0">
            {p.carts.length === 0 ? <Empty art="box" title="No carts yet." body="Carts are created when you send the card to the warehouses." /> : (
              <ul>{p.carts.map((c: any) => (
                <li key={c.id} className="flex items-center gap-3 px-4 h-11 border-b border-line last:border-0">
                  <WarehouseChip wh={c.warehouse} />
                  {c.ticket_id && <Chip kind="blocked">{c.ticket_id}</Chip>}
                  <span className="mono text-sm">{c.picked}/{c.needed}</span>
                  <span className="ml-auto">{c.status === "approved" ? <Chip kind="ok">Approved {day(c.approved_at)}</Chip> : <Chip kind="risk">Picking</Chip>}</span>
                </li>))}</ul>)}
          </Panel>

          <Panel title="Dispatch" id="pd-dispatch">
            {!trip && !proposal && <p className="text-muted">No trip yet. Plan it on the dispatch page once the carts are merged.</p>}
            {(trip ?? proposal) && (() => { const d = trip ?? proposal; return (
              <div className="space-y-3">
                <div className="flex items-center justify-between"><span className="mono">{d.trip_id}</span>
                  {d.status === "proposed" ? <Chip kind="risk">Proposed</Chip> : <Chip kind="ok">{d.status === "done" ? "Done" : "Approved"}</Chip>}</div>
                <Facts items={[["Vehicle", <span key="v">{d.vehicle} <span className="mono">{d.plate}</span></span>], ["Date", day(d.date)],
                  ["Crew", d.crew.map((c: any) => c.name + (c.is_driver ? " (driver)" : "")).join(", ")],
                  ["Departed", dayTime(d.departed_at)], ["Arrived", dayTime(d.arrived_at)], ["Back", dayTime(d.returned_at)],
                  ["Cost", tnd(d.cost_tnd)]]} />
                {d.reason && <p className="text-sm text-muted">{d.reason}</p>}
              </div>); })()}
          </Panel>

          <Panel title="Photos" id="pd-photos">
            {p.photos.length === 0 ? <p className="text-muted flex items-center gap-2"><Camera size={15} aria-hidden />Before and after photos appear here once the crew is on site.</p> : (
              <div className="grid grid-cols-2 gap-3">{p.photos.map((ph: any) => (
                <figure key={ph.id}><img src={photoUrl(ph.id)} alt={`${ph.kind} photo of ${p.project_id}`} className="rounded border border-line w-full aspect-[3/2] object-cover" />
                  <figcaption className="text-xs text-muted mt-1 capitalize">{ph.kind}, {dayTime(ph.ts)}</figcaption></figure>))}</div>)}
          </Panel>

          {p.incidents.length > 0 && (
            <Panel title="Incidents" id="pd-inc" bodyClass="p-0">
              <ul>{p.incidents.map((i: any) => (
                <li key={i.incident_id} className="px-4 py-2.5 border-b border-line last:border-0">
                  <div className="flex items-center justify-between"><span className="mono">{i.incident_id}</span>
                    {i.status === "open" ? <Chip kind="blocked">Open</Chip> : <Chip kind="neutral">Closed</Chip>}</div>
                  <p className="text-sm">{i.type}</p><p className="text-xs text-muted">{i.description} {day(i.date)}</p>
                </li>))}</ul>
            </Panel>)}
        </div>
      </div>

      <Dialog open={dlg === "date"} title={p.state === "DATE_PROPOSED" ? `Delay ${p.project_id}` : `Propose a launch date for ${p.project_id}`} onClose={() => setDlg(null)}
        actions={<><Button onClick={() => setDlg(null)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => run("propose_date", { launch_date: date })}>
          {p.state === "DATE_PROPOSED" ? "Delay to this date" : "Propose date"}</Button></>}>
        {actErr && <div className="mb-3"><ErrorState error={actErr} /></div>}
        <Field label="Launch date" htmlFor="ld" hint={`Client asked for ${day(p.requested_date)}.`}>
          <Input id="ld" type="date" value={date} min={isoDay(now())} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </Dialog>

      <Dialog open={dlg === "final"} title={`Final check for ${p.project_id}`} onClose={() => setDlg(null)}
        actions={<><Button onClick={() => setDlg(null)}>Cancel</Button><Button variant="primary" disabled={p.payment_pct < 100} loading={busy}
          onClick={() => run("final_check", {})}>Close project</Button></>}>
        {actErr && <div className="mb-3"><ErrorState error={actErr} /></div>}
        <p className="mb-3">{p.payment_pct >= 100 ? "All payments are validated by finance." : `Validated payments: ${p.payment_pct}%. Finance must validate the balance before the project can be closed.`}</p>
        <p className="text-sm text-muted">The card then moves to after-sales for the warranty period.</p>
      </Dialog>

      <Dialog open={dlg === "archive"} title={`Archive ${p.project_id}`} onClose={() => setDlg(null)}
        actions={<><Button onClick={() => setDlg(null)}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={() => run("archive", { demo_override: true })}>Archive {p.project_id}</Button></>}>
        {actErr && <div className="mb-3"><ErrorState error={actErr} /></div>}
        <p>Warranty runs until {dayYear(p.warranty_end)}. Archiving now closes the after-sales file early; the event log records this manager override. This cannot be undone.</p>
      </Dialog>

      <Dialog open={dlg === "incident"} title={`Raise an incident on ${p.project_id}`} onClose={() => setDlg(null)}
        actions={<><Button onClick={() => setDlg(null)}>Cancel</Button><Button variant="danger" loading={busy} disabled={inc.type.trim().length < 3}
          onClick={async () => {
            setBusy(true); setActErr(null);
            try { const r = await api<any>("/incidents", { body: { project_id: pid, ...inc } }); toast({ kind: "blocked", title: `Ticket ${r.ticket_id} raised`, body: "Card is back at stock request." }); setDlg(null); reload(); }
            catch (e) { setActErr(e as ApiError); } finally { setBusy(false); }
          }}>Raise red ticket</Button></>}>
        {actErr && <div className="mb-3"><ErrorState error={actErr} /></div>}
        <p className="mb-3 text-muted">The card goes back to stock request with a red ticket. Warehouses re-pick with the same flow.</p>
        <div className="space-y-3">
          <Field label="What happened" htmlFor="it"><Input id="it" value={inc.type} onChange={(e) => setInc({ ...inc, type: e.target.value })} placeholder="Missing part on site" /></Field>
          <Field label="Details" htmlFor="id"><Input id="id" value={inc.description} onChange={(e) => setInc({ ...inc, description: e.target.value })} /></Field>
        </div>
      </Dialog>
    </div>
  );
}

/** STEG / ANME administrative file: steps in order, the next one can be recorded here; tests from the crew. */
function AdminFile({ pid, onChange }: { pid: string; onChange: () => void }) {
  const { data, reload } = useFetch<any>(`/projects/${pid}/admin-file`);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  useLiveRefresh(["project"], reload);
  if (!data) return null;
  const next = data.steps.find((x: any) => x.key === data.next);
  const record = async () => {
    setBusy(true); setErr(null);
    try { await api(`/projects/${pid}/admin-file/${data.next}`, { body: { note } }); setNote(""); reload(); onChange(); }
    catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  };
  const t = data.test;
  return (
    <Panel title="Administrative file (STEG / ANME)" id="pd-admin">
      <Stepper vertical steps={data.steps.map((x: any) => ({ label: x.label, done: !!x.done_at, current: x.key === data.next,
        detail: x.done_at ? `${dayTime(x.done_at)}${x.note ? ` · ${x.note}` : ""}` : undefined }))} />
      {t && <div className={`mt-4 rounded-lg p-3 text-sm ${t.ok ? "bg-ok-bg" : "bg-blocked-bg"}`}>
        <p className="font-semibold">{t.ok ? "Electrical tests passed" : "Electrical tests failed"} <span className="font-normal text-muted">· {dayTime(t.ts)}</span></p>
        <p className="mono mt-1">DC {t.dc_voltage_v} V · {t.insulation_mohm} MΩ · {t.earth_ohm} Ω</p>
        {!t.ok && <ul className="list-disc pl-5 mt-1">{t.reasons.map((r: string) => <li key={r}>{r}</li>)}</ul>}</div>}
      {next && (
        <div className="mt-4 border-t border-line pt-4 flex flex-col gap-2">
          {err && <ErrorState error={err} />}
          {data.can_do_next ? <>
            <Field label="Reference or note (optional)" htmlFor="afn"><Input id="afn" value={note} onChange={(e) => setNote(e.target.value)} placeholder="STEG file no." /></Field>
            <Button variant="primary" loading={busy} onClick={record}>{`Record: ${next.label}`}</Button></>
            : <p className="text-sm text-muted">{`Next: ${next.label}. Possible after the installation and passed electrical tests.`}</p>}
        </div>)}
    </Panel>
  );
}

const PAY_KIND: Record<string, string> = { deposit: "Deposit", balance: "Balance", bank_loan: "Bank loan", subsidy: "ANME subsidy", other: "Other" };

/** Payments of the project: recorded here when received, counted once finance validates them. */
function Payments({ pid, contract, onChange }: { pid: string; contract: number; onChange: () => void }) {
  const { data, reload } = useFetch<any[]>(`/finance/payments?project_id=${pid}`);
  const [f, setF] = useState({ amount: "", method: "transfer", reference: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  useLiveRefresh(["notification"], () => { reload(); onChange(); });
  const rows = data ?? [];
  const valid = rows.filter((x) => x.status === "validated").reduce((a, x) => a + x.amount_tnd, 0);
  const pend = rows.filter((x) => x.status === "pending").reduce((a, x) => a + x.amount_tnd, 0);
  const add = async () => {
    setBusy(true); setErr(null);
    try { await api("/finance/payments", { body: { project_id: pid, amount_tnd: Number(f.amount.replace(",", ".")), kind: "balance", method: f.method, reference: f.reference } });
      setF({ amount: "", method: "transfer", reference: "" }); reload(); }
    catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  };
  return (
    <Panel title="Payments" id="pd-payments">
      <div className="grid grid-cols-3 gap-2 text-sm mb-3">
        <div><p className="text-muted">Contract</p><p className="font-semibold tabular-nums">{tnd(contract)}</p></div>
        <div><p className="text-muted">Validated</p><p className="font-semibold tabular-nums text-ok">{tnd(valid)}</p></div>
        <div><p className="text-muted">Outstanding</p><p className="font-semibold tabular-nums">{tnd(Math.max(contract - valid, 0))}</p></div>
      </div>
      <ul className="flex flex-col divide-y divide-line">{rows.map((x) => (
        <li key={x.id} className="py-2 flex items-center justify-between gap-2 text-sm">
          <span className="min-w-0"><span className="font-medium">{PAY_KIND[x.kind] ?? x.kind}</span> <span className="text-muted">· {payMethod(x.method)}{x.reference && ` · ${x.reference}`}</span>
            <span className="block text-xs text-muted">{dayTime(x.received_at)}</span></span>
          <span className="flex items-center gap-2 shrink-0"><span className="tabular-nums">{tnd(x.amount_tnd)}</span>
            <Chip kind={x.status === "validated" ? "ok" : x.status === "rejected" ? "blocked" : "risk"}>{x.status === "validated" ? "Validated" : x.status === "rejected" ? "Rejected" : "To validate"}</Chip></span>
        </li>))}</ul>
      {pend > 0 && <p className="text-xs text-muted mt-2">{`${tnd(pend)} waiting for validation by finance.`}</p>}
      {contract - valid - pend > 0.5 && (
        <div className="mt-3 border-t border-line pt-3 flex flex-col gap-2">
          {err && <ErrorState error={err} />}
          <p className="text-sm font-medium">Record a payment received</p>
          <div className="grid grid-cols-3 gap-2">
            <Input aria-label="Amount (TND)" placeholder="Amount (TND)" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
            <select aria-label="Method" className="h-10 rounded-lg border border-line-strong bg-surface px-2" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
              {["transfer", "cheque", "cash", "card"].map((m) => <option key={m} value={m}>{payMethod(m)}</option>)}</select>
            <Input aria-label="Reference" placeholder="Reference" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
          </div>
          <Button loading={busy} disabled={!f.amount} onClick={add}>Record (finance validates)</Button>
        </div>)}
    </Panel>
  );
}

/** Why a project waits (M10 and administrative rules): stage, reason, who acts, what unblocks it. */
function PlanningStatus({ pid, state }: { pid: string; state: string }) {
  const { data, reload } = useFetch<any>(`/projects/${pid}/planning`);
  useLiveRefresh(["notification", "project"], reload);
  useEffect(() => { reload(); }, [state]);
  if (!data || ["local", "in_flow"].includes(data.key)) return null;
  const good = ["independent", "grouped"].includes(data.key);
  return (
    <section className={`panel p-4 mb-5 border-l-4 ${good ? "border-l-ok" : data.key === "group_proposed" ? "border-l-brand" : "border-l-risk"}`} aria-label="Planning status">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">{data.label} <span className="font-normal text-muted text-sm">{`· ${data.road_km} km from W1`}</span></p>
          <p className="text-sm mt-1">{data.reason}</p>
          {data.nearby?.length > 0 && <p className="text-xs text-muted mt-1">{"Nearby: " + data.nearby.map((n: any) => `${n.project_id} ${n.town} ${n.km} km (${n.paid_pct}%)`).join(" · ")}</p>}
        </div>
        <dl className="text-sm grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 shrink-0">
          <dt className="text-muted">Responsible</dt><dd>{data.responsible}</dd>
          <dt className="text-muted">To unblock</dt><dd>{data.action}</dd>
        </dl>
      </div>
      {data.group_id && <Link to={`/pm/regions?open=${data.group_id}`} className="text-sm text-brand hover:underline mt-2 inline-block">{`Open group ${data.group_id}`}</Link>}
    </section>
  );
}

/** Conversation with the client (tracking page): assistant answers, messages, and the proposed date. */
function Conversation({ rid, state, onChange }: { rid: string; state: string; onChange: () => void }) {
  const { data, reload } = useFetch<any>(`/requests/${rid}/messages`);
  const [text, setText] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  useLiveRefresh(["notification", "project"], reload);
  if (!data) return null;
  const send = async () => {
    setBusy(true); setErr(null);
    try { await api(`/requests/${rid}/messages`, { body: { text, launch_date: date || null } }); setText(""); setDate(""); reload(); onChange(); }
    catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  };
  const ans: Record<string, [string, "ok" | "risk" | "brand"]> = { proposed: ["Waiting for the client", "brand"], accepted: ["Accepted by the client", "ok"], other: ["Client asks for another date", "risk"] };
  const st = ans[data.client_date];
  return (
    <section id="messages" className="panel scroll-mt-20" aria-label="Client conversation">
      <div className="flex items-center justify-between gap-2 px-5 h-12 border-b border-line">
        <h2 className="font-semibold">Client conversation</h2>
        {st && <Chip kind={st[1]}>{st[0]}</Chip>}
      </div>
      {data.proposed_date && data.client_date && <p className="px-5 pt-3 text-sm">{`Proposed date: ${day(data.proposed_date)}`}</p>}
      <ol className="px-5 py-3 flex flex-col gap-2 max-h-80 overflow-auto">
        {data.messages.length === 0 && <li className="text-sm text-muted">No message yet.</li>}
        {data.messages.map((x: any) => (
          <li key={x.id} className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${x.sender === "pm" ? "self-end bg-brand text-white" : x.sender === "assistant" ? "bg-ok-bg" : "bg-paper"}`}>
            <span className="block text-xs opacity-70">{x.sender === "client" ? data.client_name : x.sender === "assistant" ? "GPCOps assistant" : "GPC"} · {dayTime(x.ts)}</span>
            <span data-i18n={x.sender === "assistant" ? undefined : "off"}>{x.text}</span></li>))}
      </ol>
      <div className="px-5 pb-4 flex flex-col gap-2 border-t border-line pt-3">
        {err && <ErrorState error={err} />}
        <Input aria-label="Message to the client" placeholder="Write to the client" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex flex-wrap items-end gap-2">
          {["NEW", "DATE_PROPOSED"].includes(state) && <Field label="Propose a date (optional)" htmlFor="cd">
            <Input id="cd" type="date" value={date} min={isoDay(now())} onChange={(e) => setDate(e.target.value)} /></Field>}
          <Button variant="primary" className="ml-auto" loading={busy} disabled={!text.trim() && !date} onClick={send}>Send</Button>
        </div>
      </div>
    </section>
  );
}
