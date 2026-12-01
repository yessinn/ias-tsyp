// M2 ranking with every part of the score visible and explained.
import { ListOrdered as LO, Ban, Trophy, Gauge } from "lucide-react";
import { StatStrip } from "../../ui/dash";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { STATE_LABEL } from "../../lib/domain";
import { day } from "../../lib/format";
import { useLiveRefresh } from "../../lib/live";
import { useFetch } from "../../lib/useFetch";
import { Chip, cx, Empty, ErrorState, PageHeader, Panel } from "../../ui";
import { ProgressRing } from "../../ui/dash";

// Colour-blind-safe set (blue, orange, teal, purple, grey); every value is also printed as a number.
const PART_COLOR = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
const PARTS = [
  { key: "crew", label: "Crew" }, { key: "distance", label: "Distance" }, { key: "payment", label: "Payment" },
  { key: "stock", label: "Stock" }, { key: "urgency", label: "Urgency" },
];

export default function Ranking() {
  const { data, error, loading, reload } = useFetch<any[]>("/ranking");
  const w = useFetch<any[]>("/admin/settings");
  const [open, setOpen] = useState<string | null>(null);
  useLiveRefresh(["project"], reload);
  const weights = Object.fromEntries((w.data ?? []).filter((s) => s.group === "M2" && s.key.startsWith("w_")).map((s) => [s.key.slice(2), +s.value]));
  const ranked = (data ?? []).filter((r) => !r.excluded);
  const excluded = (data ?? []).filter((r) => r.excluded);

  return (
    <div className="max-w-[1300px]">
      <PageHeader title="Ranking" context="Which waiting project to launch first (M2). Each score is a weighted sum you can read part by part; weights are on the admin page." />
      <div className="mb-5"><StatStrip items={[
        { icon: <LO size={20} aria-hidden />, label: "Waiting for launch", value: data ? ranked.length : "…" },
        { icon: <Trophy size={20} aria-hidden />, label: "Top priority", value: ranked[0] ? ranked[0].project_id : "…" },
        { icon: <Gauge size={20} aria-hidden />, label: "Best score", value: ranked[0] ? ranked[0].score.toFixed(2) : "…" },
        { icon: <Ban size={20} aria-hidden />, label: "Excluded (STEG)", value: data ? excluded.length : "…", tone: excluded.length ? "risk" : undefined },
      ]} /></div>
      {error && <ErrorState error={error} retry={reload} />}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mb-3 text-sm text-muted" aria-label="Legend">
        <span>Score = weighted sum of</span>
        {PARTS.map((p, i) => <span key={p.key} className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm" style={{ background: PART_COLOR[i] }} />{p.label} × {weights[p.key] ?? "…"}</span>)}
      </div>
      <div className="flex flex-col gap-3">
        {loading && !data && [1, 2, 3].map((i) => <div key={i} className="skeleton h-24" />)}
        {data && ranked.length === 0 && <div className="panel"><Empty art="board" title="No project waiting for a launch decision." /></div>}
        {ranked.map((r, i) => {
          const wsum = PARTS.reduce((n, p) => n + (weights[p.key] ?? 0), 0) || 1;
          const isOpen = open === r.project_id;
          return (
            <article key={r.project_id} className={cx("panel p-4 sm:p-5", i < 3 && "border-l-4", i === 0 && "border-l-brand", i === 1 && "border-l-brand/60", i === 2 && "border-l-brand/30")}>
              <div className="grid grid-cols-[auto_auto_1fr] md:grid-cols-[40px_64px_minmax(180px,1.1fr)_2fr_auto] items-center gap-x-4 gap-y-3">
                <span className={cx("w-9 h-9 rounded-full grid place-items-center font-semibold", i < 3 ? "bg-brand text-white" : "bg-paper text-muted")}>{i + 1}</span>
                <ProgressRing value={Math.round(r.score * 100)} size={56} stroke={6} label={`Score ${r.score.toFixed(2)}`} />
                <div className="min-w-0">
                  <Link to={`/pm/projects/${r.project_id}`} className="mono font-semibold text-brand hover:underline">{r.project_id}</Link>
                  <p className="truncate">{r.client_name}</p>
                  <p className="text-sm text-muted truncate">{r.town} · {r.kwp} kWp · {STATE_LABEL[r.state]} · {day(r.launch_date ?? r.requested_date)}</p>
                </div>
                <div className="col-span-3 md:col-span-1">
                  <div className="flex h-3 rounded-full overflow-hidden bg-line" role="img"
                    aria-label={PARTS.map((p) => `${p.label} ${r.parts[p.key].toFixed(2)}`).join(", ")}>
                    {PARTS.map((p, k) => <span key={p.key} style={{ width: `${((weights[p.key] ?? 0) * r.parts[p.key] / wsum) * 100}%`, background: PART_COLOR[k] }} />)}
                  </div>
                  <div className="grid grid-cols-5 gap-2 mt-2 text-xs">
                    {PARTS.map((p) => (
                      <span key={p.key} className="min-w-0"><span className="block text-muted truncate">{p.label}</span>
                        <span className="font-semibold tabular-nums" style={{ color: r.parts[p.key] < 0.5 ? "var(--risk)" : undefined }}>{r.parts[p.key].toFixed(2)}</span>
                        </span>))}
                  </div>
                </div>
                <button onClick={() => setOpen(isOpen ? null : r.project_id)} aria-expanded={isOpen}
                  className="col-span-3 md:col-span-1 justify-self-start md:justify-self-end inline-flex items-center gap-1 text-sm text-brand cursor-pointer h-9">
                  {isOpen ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}Why</button>
              </div>
              {isOpen && (
                <ul className="mt-4 pt-4 border-t border-line grid sm:grid-cols-2 gap-x-6 gap-y-1.5">{PARTS.map((p) => (
                  <li key={p.key} className="text-sm"><span className="font-medium">{p.label} {r.parts[p.key].toFixed(2)}:</span> <span className="text-muted">{r.reasons[p.key]}</span></li>))}</ul>)}
            </article>
          );
        })}
      </div>
      {excluded.length > 0 && (
        <Panel title="Excluded" id="rk-ex" className="mt-4" bodyClass="p-0">
          <ul>{excluded.map((r) => (
            <li key={r.project_id} className="flex items-center gap-3 px-4 h-11 border-b border-line last:border-0">
              <Link to={`/pm/projects/${r.project_id}`} className="mono text-brand hover:underline">{r.project_id}</Link>
              <span className="truncate">{r.client_name}, {r.town}</span>
              <span className="ml-auto"><Chip kind="blocked">{r.excluded}</Chip></span>
            </li>))}</ul>
        </Panel>)}
    </div>
  );
}
