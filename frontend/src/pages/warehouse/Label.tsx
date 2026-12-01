// Printable box label: project ID, warehouse, box colour (name + swatch, works in black and white), QR.
import { ArrowLeft, Printer } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { BOX_COLORS } from "../../lib/domain";
import { dayTime } from "../../lib/format";
import { useFetch } from "../../lib/useFetch";
import PartIcon from "../../parts/PartIcon";
import { Button, ErrorState } from "../../ui";

export default function Label() {
  const { cartId } = useParams();
  const { data, error } = useFetch<any>(`/warehouse/carts/${cartId}/label`);
  const [svg, setSvg] = useState("");
  useEffect(() => { if (data) QRCode.toString(data.qr_payload, { type: "svg", margin: 0, errorCorrectionLevel: "M" }).then(setSvg); }, [data]);
  if (error) return <div className="p-6"><ErrorState error={error} /></div>;
  if (!data) return <div className="p-6"><div className="skeleton h-64 max-w-md" /></div>;
  const w1 = data.warehouse === "W1";
  const boxes = data.lines.length;
  return (
    <div className="min-h-dvh bg-paper p-6">
      <div className="no-print flex items-center gap-3 mb-6">
        <Link to="/warehouse" className="inline-flex items-center gap-1 text-muted hover:text-ink"><ArrowLeft size={15} aria-hidden />Pick queue</Link>
        <Button variant="primary" className="ml-auto" icon={<Printer size={15} aria-hidden />} onClick={() => window.print()}>Print {boxes} labels</Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 print:grid-cols-2">
        {data.lines.map((l: any, i: number) => (
          <article key={l.id} className="bg-white border-2 border-ink rounded-lg p-4 break-inside-avoid" aria-label={`Label ${i + 1} of ${boxes}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="mono text-xl font-medium leading-none">{data.project_id}</p>
                <p className="mt-2 text-sm">{w1 ? "W1 heavy" : "W2 small"} · box {i + 1} of {boxes}</p>
                {data.ticket_id && <p className="mt-1 font-semibold text-blocked">INCIDENT TICKET {data.ticket_id}</p>}
              </div>
              <div className="w-24 h-24 shrink-0" aria-label={`QR code ${data.qr_payload}`} dangerouslySetInnerHTML={{ __html: svg }} />
            </div>
            <div className="mt-3 flex items-center gap-3 border-t-2 border-ink pt-3">
              <span className="w-10 h-10 rounded border-2 border-ink" style={{ background: data.box_color ? BOX_COLORS[data.box_color] : "transparent" }} aria-hidden />
              <div><p className="text-lg font-semibold capitalize">{data.box_color ?? "Colour pending"}</p>
                <p className="text-xs text-muted">Box colour of the merged project</p></div>
              <span className={`ml-auto px-2 py-1 rounded font-semibold ${w1 ? "bg-w1 text-white" : "bg-w2 text-ink"}`}>{data.warehouse}</span>
            </div>
            <p className="mt-3 mono text-sm flex items-center gap-2"><PartIcon sku={l.sku} size={28} />{l.sku} × {l.qty_picked}</p>
            <p className="text-xs text-muted">{l.name}</p>
            <p className="mt-2 mono text-xs text-muted">{data.qr_payload} · {dayTime(data.approved_at)}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
