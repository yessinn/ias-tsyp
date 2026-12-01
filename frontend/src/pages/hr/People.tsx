// People (HR): punctuality of field staff measured by the app itself (departure, before photo, site visit, cart),
// a score per employee (M11), editable bonus / warning rules, and the awards HR approves (finance is told).
import { Award, CheckCircle2, Clock, Flame, Plus, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, ApiError } from "../../lib/api";
import { dayTime, tnd } from "../../lib/format";
import { useLiveRefresh } from "../../lib/live";
import { useFetch } from "../../lib/useFetch";
import { Avatar, Button, Chip, cx, Drawer, Empty, ErrorState, Field, Input, PageHeader, Reasons, Select, Table, Tabs, useToast } from "../../ui";
import { StatStrip } from "../../ui/dash";

const TEAM: Record<string, string> = { all: "Everyone", crew: "Drivers and installers", tech_eng: "Technical engineers", warehouse: "Warehouses" };
const KIND: Record<string, string> = { streak: "On time in a row", rate: "Punctual month", late_count: "Late in a month (warning)" };

function Dots({ last }: { last: any[] }) {
  return <span className="inline-flex gap-1" aria-label={`${last.filter((x) => x.on_time).length} of last ${last.length} on time`}>
    {last.map((x, i) => <span key={i} title={x.on_time ? "On time" : `${Math.round(x.late_min)} min late`}
      className={cx("w-2.5 h-2.5 rounded-full", x.on_time ? "bg-ok" : "bg-blocked")} />)}</span>;
}

function ScoreBar({ v }: { v: number | null }) {
  if (v === null) return <span className="text-muted">—</span>;
  const tone = v >= 85 ? "bg-ok" : v >= 70 ? "bg-brand" : "bg-risk";
  return <span className="flex items-center gap-2 min-w-[120px]"><span className="font-semibold tabular-nums w-7 text-right">{v}</span>
    <span className="flex-1 h-2 rounded-full bg-line overflow-hidden"><span className={cx("block h-full rounded-full", tone)} style={{ width: `${v}%` }} /></span></span>;
}

export default function People() {
  const [sp] = useSearchParams();
  const ov = useFetch<any>("/hr/overview");
  const aw = useFetch<any[]>("/hr/awards");
  const rules = useFetch<any[]>("/hr/rules");
  const toast = useToast();
  const [tab, setTab] = useState(sp.get("tab") ?? "people");
  const [team, setTeam] = useState("all");
  const [open, setOpen] = useState<string | null>(null);
  const [newRule, setNewRule] = useState(false);
  const reload = () => { ov.reload(); aw.reload(); rules.reload(); };
  useLiveRefresh(["notification"], reload);
  useEffect(() => { const t = sp.get("tab"); if (t) setTab(t); }, [sp]);
  const people = (ov.data?.people ?? []).filter((p: any) => team === "all" || p.team === team);
  const todo = (aw.data ?? []).filter((a) => a.status === "proposed");
  const decide = async (a: any, d: "approve" | "reject") => {
    try { await api(`/hr/awards/${a.id}/${d}`, { body: {} });
      toast({ kind: "ok", title: d === "approve" ? (a.kind === "bonus" ? `Bonus approved: ${a.name}. Finance is told.` : `Warning noted: ${a.name}`) : "Rejected" }); reload(); }
    catch (e) { toast({ kind: "blocked", title: (e as ApiError).message }); }
  };
  const s = ov.data?.stats;
  return (
    <div className="max-w-[1300px] flex flex-col gap-5">
      <PageHeader title="People and punctuality"
        context="Measured by the app at every commitment: departure from the warehouse, before photo on site, site visit, cart preparation. No manual entry." />
      {ov.error && <ErrorState error={ov.error} retry={reload} />}
      <StatStrip items={[
        { icon: <Clock size={20} aria-hidden />, label: "On time, last 90 days", value: s ? `${s.on_time_pct}%` : "…" },
        { icon: <Flame size={20} aria-hidden />, label: "5 or more on time in a row", value: s ? s.on_streak : "…" },
        { icon: <Award size={20} aria-hidden />, label: "Bonuses and warnings to review", value: s ? s.to_review : "…", tone: s?.to_review ? "risk" : undefined },
        { icon: <CheckCircle2 size={20} aria-hidden />, label: "Bonuses approved this month", value: s ? tnd(s.bonus_month_tnd) : "…" },
      ]} />
      <section className="panel">
        <div className="px-5 pt-2"><Tabs value={tab} onChange={setTab} tabs={[{ key: "people", label: "Ranking" },
          { key: "awards", label: "Bonuses and warnings", count: todo.length }, { key: "rules", label: "Rules", count: rules.data?.length }]} /></div>

        {tab === "people" && <>
          <div className="px-5 py-3 flex flex-wrap gap-2" role="group" aria-label="Team">{Object.entries(TEAM).map(([k, l]) => (
            <button key={k} onClick={() => setTeam(k)} aria-pressed={team === k}
              className={cx("h-8 px-3 rounded-full text-sm border cursor-pointer", team === k ? "bg-ink text-white border-ink" : "border-line-strong hover:bg-paper")}>{l}</button>))}</div>
          <Table rowKey={(r: any) => r.employee_id} rows={ov.data ? people : null} onRowClick={(r: any) => setOpen(r.employee_id)}
            cols={[
              { key: "rank", label: "#", render: (r: any) => <span className="text-muted tabular-nums">{people.indexOf(r) + 1}</span> },
              { key: "name", label: "Employee", render: (r: any) => <span className="flex items-center gap-2"><Avatar name={r.name} size={28} />
                <span><span className="block font-medium" data-i18n="off">{r.name}</span><span className="text-xs text-muted">{r.role}</span></span></span> },
              { key: "score", label: "Score", render: (r: any) => <ScoreBar v={r.score} />, sort: (r: any) => r.score ?? -1 },
              { key: "rate", label: "On time", align: "right", render: (r: any) => `${r.rate_pct}%`, sort: (r: any) => r.rate_pct ?? -1 },
              { key: "streak", label: "In a row", align: "right", sort: (r: any) => r.streak,
                render: (r: any) => <span className={cx("inline-flex items-center gap-1 tabular-nums", r.streak >= 5 && "text-ok font-semibold")}>{r.streak >= 5 && <Flame size={14} aria-hidden />}{r.streak}</span> },
              { key: "last", label: "Last 10", render: (r: any) => <Dots last={r.last} /> },
              { key: "late", label: "Avg. delay when late", align: "right", render: (r: any) => r.avg_late_min ? `${r.avg_late_min} min` : "—" },
            ]} />
        </>}

        {tab === "awards" && (
          <div className="p-5 flex flex-col gap-3">
            {aw.data && todo.length === 0 && <Empty art="check" title="Nothing to review." />}
            {todo.map((a) => (
              <div key={a.id} className={cx("rounded-xl border p-4 flex flex-wrap items-center gap-4", a.kind === "bonus" ? "border-ok/40 bg-ok-bg" : "border-risk/40 bg-risk-bg")}>
                <span className={cx("w-10 h-10 rounded-full grid place-items-center text-white", a.kind === "bonus" ? "bg-ok" : "bg-risk")}>
                  {a.kind === "bonus" ? <Award size={18} aria-hidden /> : <ShieldAlert size={18} aria-hidden />}</span>
                <div className="flex-1 min-w-[260px]">
                  <p className="font-semibold"><span data-i18n="off">{a.name}</span> <span className="font-normal text-muted text-sm">· {a.role}</span></p>
                  <p className="text-sm">{a.reason}</p>
                  <p className="text-xs text-muted">{`Rule: ${a.rule}`}</p>
                </div>
                {a.kind === "bonus" && <p className="text-xl font-semibold tabular-nums">{tnd(a.amount_tnd)}</p>}
                <div className="flex gap-2"><Button onClick={() => decide(a, "reject")}>Reject</Button>
                  <Button variant={a.kind === "bonus" ? "success" : "primary"} onClick={() => decide(a, "approve")}>{a.kind === "bonus" ? "Approve bonus" : "Noted, talk with them"}</Button></div>
              </div>))}
            <h3 className="font-semibold mt-4">History</h3>
            <Table rowKey={(r: any) => r.id} rows={aw.data ? aw.data.filter((a) => a.status !== "proposed").slice(0, 40) : null}
              cols={[
                { key: "when", label: "Decided", render: (r: any) => dayTime(r.decided_at) },
                { key: "name", label: "Employee", render: (r: any) => <span data-i18n="off">{r.name}</span> },
                { key: "reason", label: "Reason", render: (r: any) => r.reason },
                { key: "amount", label: "Amount", align: "right", render: (r: any) => r.kind === "bonus" ? tnd(r.amount_tnd) : "Warning" },
                { key: "status", label: "Status", render: (r: any) => <Chip kind={r.status === "approved" ? "ok" : "neutral"}>{r.status === "approved" ? "Approved" : "Rejected"}</Chip> },
              ]} />
          </div>)}

        {tab === "rules" && (
          <div className="p-5 flex flex-col gap-3">
            <div className="flex justify-between items-center"><p className="text-sm text-muted max-w-[70ch]">Rules are checked at every new commitment. A new rule looks back two months.
              Bonuses are proposed to HR, never paid automatically.</p>
              <Button variant="primary" icon={<Plus size={16} aria-hidden />} onClick={() => setNewRule(true)}>New rule</Button></div>
            {(rules.data ?? []).map((r) => (
              <div key={r.id} className={cx("rounded-xl border border-line p-4 flex flex-wrap items-center gap-4", !r.active && "opacity-60")}>
                <div className="flex-1 min-w-[240px]"><p className="font-semibold">{r.name}</p>
                  <p className="text-sm text-muted">{KIND[r.kind]} · {r.kind === "rate" ? `${r.threshold_pct}% or more, at least ${r.count} commitments` : r.kind === "streak" ? `every ${r.count} in a row` : `${r.count} or more`} · {TEAM[r.scope]}</p></div>
                <p className="tabular-nums font-semibold">{r.kind === "late_count" ? "Warning" : tnd(r.amount_tnd)}</p>
                <p className="text-sm text-muted w-40">{`${r.awards} given · ${tnd(r.paid_tnd)}`}</p>
                <Button onClick={async () => { const x = await api<any>(`/hr/rules/${r.id}`, { method: "PATCH", body: { active: !r.active } });
                  if (x.new_awards) toast({ kind: "ok", title: `${x.new_awards} new to review` }); reload(); }}>{r.active ? "Turn off" : "Turn on"}</Button>
              </div>))}
          </div>)}
      </section>
      <EmployeeDrawer id={open} onClose={() => setOpen(null)} />
      <RuleDrawer open={newRule} onClose={() => setNewRule(false)} onDone={(n) => { setNewRule(false); reload(); setTab(n ? "awards" : "rules");
        toast({ kind: "ok", title: n ? `Rule saved: ${n} new to review` : "Rule saved" }); }} />
    </div>
  );
}

function EmployeeDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data } = useFetch<any>(id ? `/hr/employees/${id}` : null);
  const d = data && data.employee_id === id ? data : null;
  return (
    <Drawer open={!!id} title={d ? d.name : ""} onClose={onClose}>
      {d && <div className="flex flex-col gap-5">
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-xl bg-paper p-3"><p className="text-xs text-muted">Score</p><p className="text-2xl font-semibold">{d.score ?? "—"}</p></div>
          <div className="rounded-xl bg-paper p-3"><p className="text-xs text-muted">On time</p><p className="text-2xl font-semibold">{d.rate_pct}%</p></div>
          <div className="rounded-xl bg-ok-bg p-3"><p className="text-xs text-muted">In a row</p><p className="text-2xl font-semibold text-ok">{d.streak}</p></div>
        </div>
        <Reasons kind="ok" items={d.reasons} />
        {d.awards.length > 0 && <div><h3 className="font-semibold mb-2">Bonuses and warnings</h3>
          <ul className="flex flex-col gap-1.5">{d.awards.slice(0, 8).map((a: any) => (
            <li key={a.id} className="text-sm flex justify-between gap-3"><span>{a.reason}</span>
              <span className="shrink-0">{a.kind === "bonus" ? tnd(a.amount_tnd) : "Warning"} · <span className="text-muted">{a.status === "proposed" ? "to review" : a.status === "approved" ? "approved" : "rejected"}</span></span></li>))}</ul></div>}
        <div><h3 className="font-semibold mb-2">Commitments</h3>
          <ol className="flex flex-col divide-y divide-line">{d.records.map((r: any) => (
            <li key={r.id} className="py-2 flex items-center gap-3 text-sm">
              <span className={cx("w-2.5 h-2.5 rounded-full shrink-0", r.on_time ? "bg-ok" : "bg-blocked")} />
              <span className="flex-1"><span className="block">{r.label}</span><span className="text-xs text-muted mono">{r.ref}</span></span>
              <span className="text-right"><span className="block">{dayTime(r.actual_at)}</span>
                <span className={cx("text-xs", r.on_time ? "text-muted" : "text-blocked font-medium")}>{r.on_time ? `planned ${dayTime(r.planned_at).split(", ")[1] ?? ""}` : `${Math.round(r.late_min)} min late`}</span></span>
            </li>))}</ol></div>
      </div>}
    </Drawer>
  );
}

function RuleDrawer({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (n: number) => void }) {
  const [f, setF] = useState({ name: "", kind: "streak", count: "10", threshold_pct: "95", amount_tnd: "120", scope: "all" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    try { const x = await api<any>("/hr/rules", { body: { ...f, count: +f.count, threshold_pct: +f.threshold_pct, amount_tnd: +f.amount_tnd } }); onDone(x.new_awards); }
    catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  };
  return (
    <Drawer open={open} title="New rule" onClose={onClose}
      footer={<Button variant="primary" loading={busy} disabled={f.name.trim().length < 3} onClick={save}>Save the rule</Button>}>
      <div className="flex flex-col gap-4">
        {err && <ErrorState error={err} />}
        <Field label="Name" htmlFor="hn"><Input id="hn" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="10 on time in a row" /></Field>
        <Field label="Type" htmlFor="hk"><Select id="hk" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
          {Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={f.kind === "rate" ? "At least, commitments" : "How many"} htmlFor="hc"><Input id="hc" inputMode="numeric" value={f.count} onChange={(e) => setF({ ...f, count: e.target.value })} /></Field>
          {f.kind === "rate" && <Field label="On time, % or more" htmlFor="ht"><Input id="ht" inputMode="numeric" value={f.threshold_pct} onChange={(e) => setF({ ...f, threshold_pct: e.target.value })} /></Field>}
          {f.kind !== "late_count" && <Field label="Bonus (TND)" htmlFor="ha"><Input id="ha" inputMode="numeric" value={f.amount_tnd} onChange={(e) => setF({ ...f, amount_tnd: e.target.value })} /></Field>}
        </div>
        <Field label="Applies to" htmlFor="hs"><Select id="hs" value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })}>
          {Object.entries(TEAM).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      </div>
    </Drawer>
  );
}
