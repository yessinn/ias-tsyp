// Purchasing home: stock runway (days of cover, sorted by risk), 7-day forecast and the reorder proposal (M4).
import { AlertTriangle as AT, CircleDollarSign, OctagonX as OX, PackagePlus } from "lucide-react";
import { StatStrip } from "../../ui/dash";
import { useMemo, useState } from "react";
import { api, ApiError } from "../../lib/api";
import { day, num, tnd } from "../../lib/format";
import { useFetch } from "../../lib/useFetch";
import { PartTag } from "../../parts/PartIcon";
import { Button, Chip, Dialog, ErrorState, PageHeader, Panel, Table, useToast, WarehouseChip } from "../../ui";

const MAX_DAYS = 60;

function RunwayChart({ rows }: { rows: any[] }) {
  // Horizontal bars of days of cover, from zero. Direct labels. Risk shown with text, not colour alone.
  return (
    <div role="img" aria-label="Days of stock cover per item, sorted by risk">
      <ul className="flex flex-col gap-1.5">
        {rows.map((r) => {
          const dc = r.days_cover ?? MAX_DAYS;
          const w = Math.min(100, (dc / MAX_DAYS) * 100);
          const bar = r.risk === "blocked" ? "bg-blocked" : r.risk === "risk" ? "bg-risk" : "bg-ink/70";
          return (
            <li key={r.sku} className="grid grid-cols-[110px_1fr_auto] sm:grid-cols-[130px_1fr_150px] items-center gap-3 h-7">
              <span className="mono text-sm truncate" title={r.name}>{r.sku}</span>
              <span className="relative h-4 bg-line/60 rounded-sm">
                <span className={`absolute inset-y-0 left-0 rounded-sm ${bar}`} style={{ width: `${Math.max(w, 1)}%` }} />
                {r.lead_time_days <= MAX_DAYS && <span className="absolute -inset-y-1 border-l-2 border-dashed border-ink" style={{ left: `${(r.lead_time_days / MAX_DAYS) * 100}%` }}
                  title={`Lead time ${r.lead_time_days} days`} aria-hidden />}
              </span>
              <span className="text-sm whitespace-nowrap">
                <span className="mono">{r.days_cover === null ? "no use" : r.days_cover > MAX_DAYS ? `> ${MAX_DAYS} d` : `${num(r.days_cover, 0)} d`}</span>
                {r.risk !== "ok" && <span className={`ml-2 ${r.risk === "blocked" ? "text-blocked" : "text-risk"}`}>{r.risk === "blocked" ? "order now" : "at risk"}</span>}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs text-muted">Bar: days of cover at the current smoothed use (scale 0–{MAX_DAYS} days). Dashed line: supplier lead time.
        A bar shorter than its line means stock ends before an order can arrive.</p>
    </div>
  );
}

export default function Runway() {
  const { data, error, loading, reload } = useFetch<any[]>("/purchasing/forecast");
  const toast = useToast();
  const [order, setOrder] = useState<any | null>(null);
  const [qty, setQty] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const atRisk = (data ?? []).filter((r) => r.risk !== "ok");
  const worst = atRisk[0];
  const runway = useMemo(() => (data ?? []).slice(0, 17), [data]);
  const title = worst ? `${atRisk.length} item${atRisk.length > 1 ? "s" : ""} need an order. ${worst.sku} first: order by ${day(worst.latest_order_date)}.`
    : "All items covered beyond their lead time.";

  const place = async () => {
    setBusy(true); setErr(null);
    try { await api("/purchasing/orders", { body: { sku: order.sku, qty } }); toast({ kind: "ok", title: `Order placed: ${order.sku} × ${qty}`, body: `Expected in ${order.lead_time_days} days.` }); setOrder(null); reload(); }
    catch (e) { setErr(e as ApiError); } finally { setBusy(false); }
  };

  return (
    <div className="max-w-[1400px]">
      <PageHeader title="Stock runway" context="How long each item lasts, what the next 7 days need, and what to order by when (M4). Planned projects count as demand." />
      <div className="mb-5"><StatStrip items={[
        { icon: <AT size={20} aria-hidden />, label: "Items at risk", value: data ? atRisk.length : "…", tone: atRisk.length ? "risk" : undefined },
        { icon: <OX size={20} aria-hidden />, label: "Order today", value: data ? data.filter((r) => r.risk === "blocked").length : "…", tone: data?.some((r) => r.risk === "blocked") ? "blocked" : undefined },
        { icon: <CircleDollarSign size={20} aria-hidden />, label: "Proposed order value", value: data ? tnd(data.reduce((n, r) => n + r.order_value_tnd, 0)) : "…" },
        { icon: <PackagePlus size={20} aria-hidden />, label: "Units on the way", value: data ? data.reduce((n, r) => n + r.incoming, 0) : "…", to: "/purchasing/orders" },
      ]} /></div>
      {error && <ErrorState error={error} retry={reload} />}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <Panel className="min-w-0" title={loading && !data ? "Loading…" : title} id="rw-chart">
          {loading && !data ? <div className="space-y-2">{Array.from({ length: 10 }).map((_, i) => <div key={i} className="skeleton h-5" />)}</div> : <RunwayChart rows={runway} />}
        </Panel>
        <Panel className="min-w-0" title="Reorder proposal" id="rw-reorder" bodyClass="p-0">
          <Table caption="Reorder proposal" loading={loading} rows={data ? data.filter((r) => r.reorder_qty > 0 || r.risk !== "ok") : null} rowKey={(r) => r.sku}
            empty={<p className="p-6 text-muted text-center">Nothing to order this week.</p>}
            cols={[
              { key: "sku", label: "Item", render: (r) => <PartTag sku={r.sku} sub={r.name} /> },
              { key: "stock", label: "Stock", align: "right", sort: (r) => r.stock, render: (r) => <span className="mono">{r.stock}</span> },
              { key: "f7", label: "Next 7 d", align: "right", render: (r) => <span className="mono" title={`Committed by projects: ${r.committed_7d}`}>{r.forecast_7d}</span> },
              { key: "qty", label: "Order", align: "right", sort: (r) => r.reorder_qty, render: (r) => <span className="mono font-medium">{r.reorder_qty}</span> },
              { key: "by", label: "Order by", sort: (r) => r.latest_order_date ?? "9", render: (r) => r.risk === "blocked" ? <Chip kind="blocked">Today</Chip>
                : <span className={`whitespace-nowrap ${r.risk === "risk" ? "text-risk font-medium" : ""}`}>{day(r.latest_order_date)}</span> },
              { key: "act", label: "", align: "right", render: (r) => <Button onClick={() => { setOrder(r); setQty(Math.max(r.reorder_qty, 1)); setErr(null); }}>Order</Button> },
            ]} />
          {atRisk.some((r) => r.reasons.length) && (
            <details className="border-t border-line"><summary className="cursor-pointer px-5 h-11 flex items-center text-sm font-medium hover:bg-paper">Why these orders ({atRisk.reduce((n, r) => n + r.reasons.length, 0)})</summary>
              <ul className="px-5 pb-4 space-y-1 text-sm">{atRisk.flatMap((r) => r.reasons.map((x: string) => <li key={r.sku + x}><span className="mono">{r.sku}</span>: {x}</li>))}</ul></details>)}
        </Panel>
      </div>

      <Panel title="7-day forecast and cover, all items" id="rw-all" className="mt-4" bodyClass="p-0">
        <Table caption="All items" loading={loading} rows={data} rowKey={(r) => r.sku} initialSort={{ key: "cover", dir: 1 }}
          cols={[
            { key: "sku", label: "SKU", sort: (r) => r.sku, render: (r) => <PartTag sku={r.sku} size={24} /> },
            { key: "name", label: "Item", render: (r) => r.name },
            { key: "wh", label: "Warehouse", render: (r) => <WarehouseChip wh={r.warehouse} /> },
            { key: "stock", label: "Stock", align: "right", sort: (r) => r.stock, render: (r) => <span className="mono">{r.stock} {r.unit}</span> },
            { key: "lvl", label: "Use per day", align: "right", sort: (r) => r.level_per_day, render: (r) => <span className="mono">{num(r.level_per_day, 1)}</span> },
            { key: "cover", label: "Days of cover", align: "right", sort: (r) => r.days_cover ?? 9999, render: (r) => <span className="mono">{r.days_cover ?? "—"}</span> },
            { key: "f7", label: "Next 7 days", align: "right", sort: (r) => r.forecast_7d, render: (r) => <span className="mono">{r.forecast_7d}</span> },
            { key: "in", label: "Incoming", align: "right", render: (r) => <span className="mono">{r.incoming || "—"}</span> },
            { key: "trend", label: "Trend", render: (r) => r.rising ? <Chip kind="risk">Rising</Chip> : <span className="text-muted text-sm">Stable</span> },
            { key: "risk", label: "Status", sort: (r) => ({ blocked: 0, risk: 1, ok: 2 } as any)[r.risk], render: (r) =>
              r.risk === "ok" ? <Chip kind="ok">Covered</Chip> : r.risk === "risk" ? <Chip kind="risk">At risk</Chip> : <Chip kind="blocked">Order now</Chip> },
          ]} />
      </Panel>

      <Dialog open={!!order} title={`Order ${order?.sku ?? ""}`} onClose={() => setOrder(null)}
        actions={<><Button onClick={() => setOrder(null)}>Cancel</Button><Button variant="primary" loading={busy} disabled={qty < 1} onClick={place}>Place order</Button></>}>
        {err && <div className="mb-3"><ErrorState error={err} /></div>}
        {order && <div className="space-y-3">
          <p>{order.name}. Supplier <span className="mono">{order.supplier_id}</span>, lead time {order.lead_time_days} days.</p>
          <label className="flex items-center gap-3">Quantity <input type="number" min={1} value={qty} onChange={(e) => setQty(+e.target.value)}
            className="w-28 h-9 px-2 mono text-right rounded border border-line-strong" /> {order.unit}</label>
          <p className="text-muted">Value {tnd(qty * order.unit_cost_tnd)}. Proposal: {order.reorder_qty} = demand over lead time and review period + safety {order.safety} − stock {order.stock} − incoming {order.incoming}.</p>
        </div>}
      </Dialog>
    </div>
  );
}
