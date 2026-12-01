// Cycle count: full (all items) or rotating (a few items). Variances are recorded and stock is corrected.
import { useMemo, useState } from "react";
import { api, ApiError } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useFetch } from "../../lib/useFetch";
import { PartTag } from "../../parts/PartIcon";
import { Button, Chip, Dialog, ErrorState, PageHeader, Panel, Table, Tabs, useToast } from "../../ui";
import { nowMs } from "../../lib/clock";

export default function Count() {
  const { user } = useAuth();
  const wh = user!.app_role === "wh1" ? "W1" : "W2";
  const items = useFetch<any[]>("/warehouse/items");
  const toast = useToast();
  const [kind, setKind] = useState<"rotating" | "full">("rotating");
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [confirm, setConfirm] = useState(false);
  // Rotating count: the 4 items with the oldest… here simply every third slot, changing by week number.
  const week = Math.floor(nowMs() / (7 * 864e5));
  const list = useMemo(() => (items.data ?? []).filter((_it, i) => kind === "full" || i % 3 === week % 3), [items.data, kind, week]);
  const filled = list.filter((it) => counts[it.sku] !== undefined && counts[it.sku] !== "");
  const variances = filled.filter((it) => +counts[it.sku] !== it.stock_qty);

  const submit = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await api<any[]>("/warehouse/counts", { body: { kind, counts: Object.fromEntries(filled.map((it) => [it.sku, +counts[it.sku]])) } });
      toast({ kind: "ok", title: `${kind === "full" ? "Full" : "Rotating"} count saved`, body: `${r.length} items, ${r.filter((x) => x.variance).length} with a variance.` });
      setCounts({}); setConfirm(false); items.reload();
    } catch (e) { setErr(e as ApiError); setConfirm(false); } finally { setBusy(false); }
  };

  return (
    <div className="max-w-[1100px]">
      <PageHeader title="Cycle count" context={`Count what is on the shelf in ${wh}. The system shows the expected quantity after you type yours.`}
        action={<Button size="lg" variant="primary" disabled={filled.length === 0} onClick={() => setConfirm(true)}>Save count ({filled.length})</Button>} />
      {err && <div className="mb-4"><ErrorState error={err} /></div>}
      <Panel bodyClass="p-0">
        <div className="px-4 pt-1"><Tabs value={kind} onChange={(k) => { setKind(k as any); setCounts({}); }}
          tabs={[{ key: "rotating", label: "Rotating count", count: (items.data ?? []).filter((_, i) => i % 3 === week % 3).length },
            { key: "full", label: "Full count", count: items.data?.length }]} /></div>
        <Table caption="Items to count" loading={items.loading} rows={items.data ? list : null} rowKey={(r) => r.sku}
          cols={[
            { key: "slot", label: "Slot", render: (r) => <span className="mono">{r.shelf_slot}</span> },
            { key: "sku", label: "SKU", render: (r) => <PartTag sku={r.sku} size={32} /> },
            { key: "name", label: "Item", render: (r) => r.name },
            { key: "count", label: "Counted", align: "right", render: (r) => (
              <input type="number" min={0} inputMode="numeric" aria-label={`Counted ${r.sku}`} value={counts[r.sku] ?? ""}
                onChange={(e) => setCounts((c) => ({ ...c, [r.sku]: e.target.value }))}
                className="w-24 h-11 px-2 text-right mono text-md rounded border border-line-strong" />) },
            { key: "exp", label: "Expected", align: "right", render: (r) => counts[r.sku] ? <span className="mono">{r.stock_qty} {r.unit}</span> : <span className="text-muted">after count</span> },
            { key: "var", label: "Variance", align: "right", render: (r) => {
              if (!counts[r.sku]) return null;
              const v = +counts[r.sku] - r.stock_qty;
              return v === 0 ? <Chip kind="ok">Matches</Chip> : <Chip kind="risk">{v > 0 ? "+" : ""}{v}</Chip>;
            } },
          ]} />
      </Panel>
      <Dialog open={confirm} title="Save count" onClose={() => setConfirm(false)}
        actions={<><Button onClick={() => setConfirm(false)}>Back</Button><Button variant="primary" loading={busy} onClick={submit}>Save and correct stock</Button></>}>
        <p>{filled.length} items counted, {variances.length} with a variance. Stock is set to your counted quantities and each change is logged.</p>
      </Dialog>
    </div>
  );
}
