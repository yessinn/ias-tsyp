// Inventory counts (full and rotating) with variances in units and TND.
import { ClipboardCheck, Scale, ListChecks, Coins } from "lucide-react";
import { ProgressRing, StatStrip } from "../../ui/dash";
import { useMemo, useState } from "react";
import { dayYear, tnd } from "../../lib/format";
import { useFetch } from "../../lib/useFetch";
import { Chip, ErrorState, PageHeader, Panel, Table, Tabs } from "../../ui";

export default function Inventory() {
  const { data, error, loading, reload } = useFetch<any[]>("/purchasing/inventory");
  const [tab, setTab] = useState("all");
  const rows = useMemo(() => (data ?? []).filter((r) => tab === "all" || r.kind === tab), [data, tab]);
  const net = rows.reduce((s, r) => s + r.variance_tnd, 0);
  const off = rows.filter((r) => r.variance !== 0).length;
  // One card per count session (same day and kind)
  const sessions = useMemo(() => {
    const g = new Map<string, any>();
    for (const r of data ?? []) {
      const key = `${r.kind}-${String(r.ts).slice(0, 10)}`;
      if (!g.has(key)) g.set(key, { key, kind: r.kind, ts: r.ts, rows: [] as any[], exact: 0, net: 0 });
      const s = g.get(key); s.rows.push(r); s.exact += r.variance === 0 ? 1 : 0; s.net += r.variance_tnd;
    }
    return [...g.values()].sort((a, b) => (a.ts < b.ts ? 1 : -1));
  }, [data]);
  return (
    <div className="max-w-[1200px]">
      <PageHeader title="Inventory counts" context="One full count a year, rotating counts in between. Warehouses count; variances correct the stock." />
      <div className="mb-5"><StatStrip items={[
        { icon: <ListChecks size={20} aria-hidden />, label: "Counted lines", value: data ? rows.length : "…" },
        { icon: <ClipboardCheck size={20} aria-hidden />, label: "Exact", value: data ? `${Math.round(100 * (rows.length - off) / Math.max(1, rows.length))}%` : "…" },
        { icon: <Scale size={20} aria-hidden />, label: "Lines with a variance", value: data ? off : "…", tone: off ? "risk" : undefined },
        { icon: <Coins size={20} aria-hidden />, label: "Net variance", value: data ? tnd(net) : "…" },
      ]} /></div>
      {error && <ErrorState error={error} retry={reload} />}
      {data && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 mb-5">
          {sessions.map((g) => (
            <section key={g.key} className="panel p-5" aria-label={`${g.kind} count ${dayYear(g.ts)}`}>
              <div className="flex items-center justify-between">
                <div><p className="font-semibold">{g.kind === "full" ? "Full count" : "Rotating count"}</p><p className="text-sm text-muted">{dayYear(g.ts)} · {g.rows.length} lines</p></div>
                <ProgressRing value={Math.round((100 * g.exact) / g.rows.length)} size={52} stroke={6} label={`${Math.round((100 * g.exact) / g.rows.length)}% exact`} />
              </div>
              <div className="flex h-2.5 rounded-full overflow-hidden bg-line mt-4" role="img" aria-label={`${g.exact} exact, ${g.rows.length - g.exact} with a variance`}>
                <span className="bg-ok" style={{ width: `${(100 * g.exact) / g.rows.length}%` }} />
                <span className="bg-risk" style={{ width: `${(100 * (g.rows.length - g.exact)) / g.rows.length}%` }} />
              </div>
              <div className="flex justify-between text-sm mt-2"><span className="text-ok">{g.exact} exact</span><span className="text-risk">{g.rows.length - g.exact} off</span>
                <span className="font-medium tabular-nums">{tnd(g.net)}</span></div>
            </section>
          ))}
        </div>
      )}
      <Panel title={data ? `${off} of ${rows.length} counted lines differ, net ${tnd(net)}` : "Counts"} id="inv" bodyClass="p-0">
        <div className="px-4 pt-1"><Tabs value={tab} onChange={setTab} tabs={[{ key: "all", label: "All" }, { key: "full", label: "Full" }, { key: "rotating", label: "Rotating" }]} /></div>
        <Table caption="Inventory counts" loading={loading} rows={data ? rows : null} rowKey={(r) => r.id} maxHeight="calc(100dvh - 300px)"
          cols={[
            { key: "d", label: "Date", sort: (r) => r.ts, render: (r) => dayYear(r.ts) },
            { key: "k", label: "Count", render: (r) => r.kind === "full" ? "Full" : "Rotating" },
            { key: "w", label: "Wh", render: (r) => <span className="mono">{r.warehouse}</span> },
            { key: "s", label: "SKU", sort: (r) => r.sku, render: (r) => <span className="mono">{r.sku}</span> },
            { key: "e", label: "Expected", align: "right", render: (r) => <span className="mono">{r.expected_qty}</span> },
            { key: "c", label: "Counted", align: "right", render: (r) => <span className="mono">{r.counted_qty}</span> },
            { key: "v", label: "Variance", align: "right", sort: (r) => r.variance, render: (r) => r.variance === 0 ? <Chip kind="ok">0</Chip> : <Chip kind="risk">{r.variance > 0 ? "+" : ""}{r.variance}</Chip> },
            { key: "t", label: "Value", align: "right", sort: (r) => r.variance_tnd, render: (r) => <span className="mono">{tnd(r.variance_tnd)}</span> },
            { key: "b", label: "By", render: (r) => <span className="mono">{r.counted_by}</span> },
          ]} />
      </Panel>
    </div>
  );
}
