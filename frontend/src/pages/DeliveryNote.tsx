// Printable delivery note (Bon de livraison). Warehouses get it without the client's name.
import { Printer } from "lucide-react";
import { useParams } from "react-router-dom";
import { dayTime, day } from "../lib/format";
import { useFetch } from "../lib/useFetch";
import { BoxSwatch, Button, ErrorState } from "../ui";

export default function DeliveryNote() {
  const { number = "" } = useParams();
  const { data: b, error } = useFetch<any>(`/delivery-notes/${number}`);
  if (error) return <div className="p-8"><ErrorState error={error} /></div>;
  if (!b) return <div className="p-8"><div className="skeleton h-96 max-w-3xl" /></div>;
  return (
    <div className="min-h-dvh bg-paper p-6 print:p-0 print:bg-white">
      <article className="max-w-3xl mx-auto bg-surface p-10 shadow-card print:shadow-none">
        <header className="flex items-start justify-between gap-4 border-b border-line pb-5">
          <div className="flex items-center gap-3"><img src="/gpc-mark.png" alt="" className="h-12 w-auto" />
            <div><p className="font-semibold text-lg">Green Power Company</p><p className="text-sm text-muted">Sfax, Tunisia</p></div></div>
          <div className="text-right"><p className="text-xl font-semibold">Delivery note</p><p className="mono text-lg">{b.number}</p>
            <p className="text-sm text-muted">{day(b.date)}</p></div>
        </header>
        <dl className="grid grid-cols-2 gap-x-8 gap-y-2 py-5 text-sm">
          <div><dt className="text-muted">Project</dt><dd className="mono font-medium">{b.project_id}{b.client_name && <span className="font-sans font-normal"> · {b.client_name}</span>}</dd></div>
          <div><dt className="text-muted">Site</dt><dd>{b.town} · {b.kwp} kWp</dd></div>
          <div><dt className="text-muted">Trip</dt><dd className="mono">{b.trip_id}</dd></div>
          <div><dt className="text-muted">Vehicle</dt><dd>{b.vehicle} · <span className="mono">{b.plate}</span></dd></div>
          <div className="col-span-2"><dt className="text-muted">Crew</dt><dd>{b.crew.map((c: any) => c.name + (c.is_driver ? " (driver)" : "")).join(", ")}</dd></div>
          {b.box_color && <div><dt className="text-muted">Box colour</dt><dd className="flex items-center gap-2"><BoxSwatch color={b.box_color} />{b.box_color}</dd></div>}
        </dl>
        <table className="w-full text-sm border-t border-line">
          <thead><tr className="text-left text-muted"><th className="py-2">Item</th><th>Description</th><th>Warehouse</th><th className="text-right">Qty</th><th className="text-right w-20">Checked</th></tr></thead>
          <tbody>{b.lines.map((l: any) => (
            <tr key={l.sku} className="border-t border-line"><td className="py-2 mono">{l.sku}</td><td>{l.name}</td><td>{l.warehouse}</td>
              <td className="text-right tabular-nums">{l.qty}</td><td className="text-right">{b.confirmed_at ? "✓" : "☐"}</td></tr>))}</tbody>
        </table>
        <footer className="grid grid-cols-2 gap-8 mt-8 text-sm">
          <div className="border-t border-line pt-2"><p className="text-muted">Delivered by</p><p>{b.crew.find((c: any) => c.is_driver)?.name}</p></div>
          <div className="border-t border-line pt-2"><p className="text-muted">Received by</p>
            <p>{b.confirmed_at ? <>{b.received_by} <span className="text-muted">· {dayTime(b.confirmed_at)}</span></> : "—"}</p></div>
        </footer>
        <div className="mt-8 flex justify-end no-print"><Button variant="primary" icon={<Printer size={16} aria-hidden />} onClick={() => window.print()}>Print / PDF</Button></div>
      </article>
    </div>
  );
}
