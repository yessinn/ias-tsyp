// Purchase orders: open and past, with late deliveries; receive an open order (stock goes up).
import { Clock, PackageCheck, Timer, Truck } from "lucide-react";
import { StatStrip } from "../../ui/dash";
import { useState } from "react";
import { api } from "../../lib/api";
import { day } from "../../lib/format";
import { useFetch } from "../../lib/useFetch";
import { PartTag } from "../../parts/PartIcon";
import { Button, Chip, Empty, ErrorState, PageHeader, Panel, Table, useToast } from "../../ui";
import { now } from "../../lib/clock";

export default function Orders() {
  const { data, error, loading, reload } = useFetch<any[]>("/purchasing/orders");
  const toast = useToast();
  const [busy, setBusy] = useState<number | null>(null);
  const status = (o: any) => {
    if (o.status === "open") return new Date(o.expected_on) < now() ? <Chip kind="risk">Overdue</Chip> : <Chip kind="brand">On the way</Chip>;
    const late = (new Date(o.received_on).getTime() - new Date(o.expected_on).getTime()) / 864e5;
    return late > 0 ? <Chip kind="risk">Late {Math.round(late)} d</Chip> : <Chip kind="ok">On time</Chip>;
  };
  return (
    <div className="max-w-[1200px]">
      <PageHeader title="Purchase orders" context="Orders placed from the reorder proposal. Receiving an order adds it to stock." />
      <div className="mb-5"><StatStrip items={[
        { icon: <Truck size={20} aria-hidden />, label: "Open orders", value: data ? data.filter((o) => o.status === "open").length : "…" },
        { icon: <Clock size={20} aria-hidden />, label: "Overdue", value: data ? data.filter((o) => o.status === "open" && new Date(o.expected_on) < now()).length : "…",
          tone: data?.some((o) => o.status === "open" && new Date(o.expected_on) < now()) ? "risk" : undefined },
        { icon: <PackageCheck size={20} aria-hidden />, label: "Received", value: data ? data.filter((o) => o.status === "received").length : "…" },
        { icon: <Timer size={20} aria-hidden />, label: "Delivered late", value: data ? `${Math.round(100 * data.filter((o) => o.received_on && o.received_on > o.expected_on).length / Math.max(1, data.filter((o) => o.received_on).length))}%` : "…" },
      ]} /></div>
      {error && <ErrorState error={error} retry={reload} />}
      <Panel bodyClass="p-0">
        <Table caption="Purchase orders" loading={loading} rows={data} rowKey={(r) => r.id} maxHeight="calc(100dvh - 260px)"
          empty={<Empty art="box" title="No orders yet." body="Place one from the stock runway." />}
          cols={[
            { key: "id", label: "PO", render: (r) => <span className="mono">PO-{String(r.id).padStart(4, "0")}</span> },
            { key: "sku", label: "Item", sort: (r) => r.sku, render: (r) => <PartTag sku={r.sku} size={28} /> },
            { key: "qty", label: "Qty", align: "right", render: (r) => <span className="mono">{r.qty}</span> },
            { key: "sup", label: "Supplier", sort: (r) => r.supplier_id, render: (r) => <span className="mono">{r.supplier_id}</span> },
            { key: "ord", label: "Ordered", sort: (r) => r.ordered_on, render: (r) => day(r.ordered_on) },
            { key: "exp", label: "Expected", sort: (r) => r.expected_on, render: (r) => day(r.expected_on) },
            { key: "rec", label: "Received", render: (r) => r.received_on ? day(r.received_on) : "—" },
            { key: "st", label: "Status", render: status },
            { key: "a", label: "", align: "right", render: (r) => r.status === "open" && (
              <Button loading={busy === r.id} onClick={async () => { setBusy(r.id); try { await api(`/purchasing/orders/${r.id}/receive`, { body: {} }); toast({ kind: "ok", title: `${r.sku} × ${r.qty} received` }); reload(); } finally { setBusy(null); } }}>Receive</Button>) },
          ]} />
      </Panel>
    </div>
  );
}
