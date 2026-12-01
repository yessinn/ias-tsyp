// Supplier scorecard and most-consumed items (M5). Formulas shown, every point explained.
import { Award, Clock3, Factory, Gem } from "lucide-react";
import { StatStrip } from "../../ui/dash";
import { num, tnd } from "../../lib/format";
import { useFetch } from "../../lib/useFetch";
import { ErrorState, PageHeader, Panel, Table } from "../../ui";

export default function Suppliers() {
  const { data, error, loading, reload } = useFetch<any>("/purchasing/analytics");
  const top = data?.most_consumed ?? [];
  const maxV = Math.max(1, ...top.map((t: any) => t.value_tnd));
  const best = data?.suppliers?.[0];
  const worstLate = [...(data?.suppliers ?? [])].sort((a: any, b: any) => a.on_time_rate - b.on_time_rate)[0];
  return (
    <div className="max-w-[1300px]">
      <PageHeader title="Suppliers and consumption" context="Score = 0.5 × quality/10 + 0.3 × on-time rate + 0.2 × lead-time score. Last 90 days of stock movements." />
      <div className="mb-5"><StatStrip items={[
        { icon: <Factory size={20} aria-hidden />, label: "Suppliers", value: data ? data.suppliers.length : "…" },
        { icon: <Award size={20} aria-hidden />, label: "Best score", value: best ? `${best.supplier_id} · ${best.score.toFixed(2)}` : "…" },
        { icon: <Clock3 size={20} aria-hidden />, label: "Most late", value: worstLate ? `${worstLate.supplier_id} · ${Math.round((1 - worstLate.on_time_rate) * 100)}%` : "…", tone: worstLate && worstLate.on_time_rate < 0.8 ? "risk" : undefined },
        { icon: <Gem size={20} aria-hidden />, label: "Top spend, 90 days", value: top[0] ? top[0].sku : "…" },
      ]} /></div>
      {error && <ErrorState error={error} retry={reload} />}
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title={best ? `${best.name.replace(" (fictional)", "")} scores best; ${worstLate?.supplier_id} is late most often` : "Supplier ranking"} id="sp-rank" bodyClass="p-0">
          <Table<any> caption="Supplier ranking" loading={loading} rows={data?.suppliers ?? null} rowKey={(r) => r.supplier_id}
            cols={[
              { key: "n", label: "Supplier", render: (r) => <span><span className="mono text-sm text-muted mr-2">{r.supplier_id}</span>{r.name}</span> },
              { key: "score", label: "Score", align: "right", sort: (r) => r.score, render: (r) => (
                <span className="inline-flex items-center gap-2"><span className="w-20 h-2 bg-line rounded-sm overflow-hidden inline-block"><span className="block h-full bg-brand" style={{ width: `${r.score * 100}%` }} /></span>
                  <span className="mono">{r.score.toFixed(2)}</span></span>) },
              { key: "q", label: "Quality", align: "right", render: (r) => <span className="mono" title={`+${r.parts.quality}`}>{r.quality}/10</span> },
              { key: "ot", label: "On time", align: "right", sort: (r) => r.on_time_rate, render: (r) => <span className="mono" title={`+${r.parts.on_time}`}>{Math.round(r.on_time_rate * 100)}%</span> },
              { key: "late", label: "Late", align: "right", render: (r) => <span className="mono">{r.late}/{r.orders}{r.late ? `, avg ${r.avg_delay_days} d` : ""}</span> },
              { key: "lt", label: "Lead", align: "right", render: (r) => <span className="mono" title={`+${r.parts.lead_time}`}>{r.lead_days} d</span> },
            ]} />
        </Panel>
        <Panel title={top[0] ? `${top[0].sku} is the largest spend over 90 days (${tnd(top[0].value_tnd)})` : "Most consumed"} id="sp-top">
          {loading && !data && <div className="space-y-2">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton h-5" />)}</div>}
          <ul className="flex flex-col gap-2" role="img" aria-label="Most consumed items by value">
            {top.map((t: any) => (
              <li key={t.sku} className="grid grid-cols-[110px_1fr_auto] items-center gap-3">
                <span className="mono text-sm truncate" title={t.name}>{t.sku}</span>
                <span className="h-4 bg-line/60 rounded-sm"><span className="block h-full bg-ink/70 rounded-sm" style={{ width: `${(t.value_tnd / maxV) * 100}%` }} /></span>
                <span className="text-sm mono whitespace-nowrap">{tnd(t.value_tnd)} <span className="text-muted">({num(t.qty)} {t.unit})</span></span>
              </li>))}
          </ul>
          <p className="mt-3 text-xs text-muted">Value = quantity out of stock × unit cost. Bars start at zero.</p>
        </Panel>
      </div>
    </div>
  );
}
