// Warehouse task screen (tablet first): queue by project ID only, tap a line -> the shelf lights its slot,
// choose retrieve or add and the quantity, scan the box QR (camera or simulate), approve the cart.
import { Camera, Minus, Plus, Printer, ScanLine } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import VirtualShelf from "../../hw/VirtualShelf";
import { api, ApiError } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { ago } from "../../lib/format";
import { useLiveRefresh } from "../../lib/live";
import { useFetch } from "../../lib/useFetch";
import PartImage from "../../parts/PartImage";
import { BoxSwatch, Button, Chip, cx, Dialog, Empty, ErrorState, PageHeader, useToast } from "../../ui";
import { StatStrip } from "../../ui/dash";
import { ClipboardList, Layers, PackageOpen, TriangleAlert } from "lucide-react";

export default function PickQueue() {
  const { user } = useAuth();
  const wh = user!.app_role === "wh1" ? "W1" : "W2";
  const queue = useFetch<any>("/warehouse/queue");
  const shelf = useFetch<any>("/warehouse/shelf");
  const codes = useFetch<any[]>("/warehouse/qr-codes");
  const toast = useToast();
  const [cartId, setCartId] = useState<number | null>(null);
  const [lineId, setLineId] = useState<number | null>(null);
  const [dir, setDir] = useState<"retrieve" | "add">("retrieve");
  const [qty, setQty] = useState(1);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  useLiveRefresh(["cart", "notification"], queue.reload);

  const open: any[] = queue.data?.open ?? [];
  const cart = open.find((c) => c.cart_id === cartId) ?? null;
  useEffect(() => { if (!cart && open.length) setCartId(open[0].cart_id); }, [open.length]);
  const line = cart?.lines.find((l: any) => l.id === lineId) ?? null;
  const lineSku = line?.sku;
  const sortedCodes = useMemo(() => [...(codes.data ?? [])].sort((a, b) => (a.sku === lineSku ? -1 : b.sku === lineSku ? 1 : 0)),
    [codes.data, lineSku]);
  const allDone = cart && cart.lines.every((l: any) => l.qty_picked === l.qty_needed && l.scan_ok);

  const tapLine = async (l: any) => {
    setLineId(l.id); setResult(null); setErr(null); setDir("retrieve");
    setQty(Math.max(1, l.qty_needed - l.qty_picked));
    try { await api(`/warehouse/carts/${cart.cart_id}/light`, { body: { line_id: l.id } }); }
    catch (e) { setErr(e as ApiError); }
  };
  const scan = async (qr: string) => {
    if (!line) return;
    setBusy("scan"); setErr(null); setScanOpen(false);
    try {
      await api(`/warehouse/carts/${cart.cart_id}/scan`, { body: { line_id: line.id, qr, qty, direction: dir } });
      setResult({ ok: true, text: `Match: ${line.sku}. ${dir === "retrieve" ? "Added" : "Put back"} ${qty} ${line.unit}.` });
      await queue.reload();
    } catch (e) {
      const ae = e as ApiError;
      setResult({ ok: false, text: ae.message.split(". Put it back")[0] + ". Stock unchanged." });
      setErr(ae);
    } finally { setBusy(null); }
  };
  const approve = async () => {
    setBusy("approve"); setErr(null);
    try {
      const r = await api<any>(`/warehouse/carts/${cart.cart_id}/approve`, { body: {} });
      toast({ kind: "ok", title: `Cart ${cart.project_id} approved`, body: r.box_color ? `Stock updated. Box colour: ${r.box_color}.` : "Stock updated." });
      setConfirm(false); setCartId(null); setLineId(null); setResult(null);
      queue.reload();
    } catch (e) { setErr(e as ApiError); setConfirm(false); } finally { setBusy(null); }
  };

  return (
    <div className="max-w-[1500px] pb-28">
      <PageHeader title={wh === "W1" ? "Warehouse 1 · heavy" : "Warehouse 2 · small"} context="Requests show the project ID only." />
      <div className="mb-5"><StatStrip items={[
        { icon: <ClipboardList size={20} aria-hidden />, label: "Carts to pick", value: queue.data ? open.length : "…" },
        { icon: <Layers size={20} aria-hidden />, label: "Lines left", value: queue.data ? open.reduce((n: number, c: any) => n + c.lines.filter((l: any) => l.qty_picked < l.qty_needed).length, 0) : "…" },
        { icon: <TriangleAlert size={20} aria-hidden />, label: "Low stock", value: shelf.data ? shelf.data.slots.filter((x: any) => x.stock_qty < x.min_stock).length : "…",
          tone: shelf.data?.slots.some((x: any) => x.stock_qty < x.min_stock) ? "risk" : undefined, to: "/warehouse/count" },
        { icon: <PackageOpen size={20} aria-hidden />, label: "Slots used", value: shelf.data ? `${shelf.data.slots.length} / ${shelf.data.led_slots}` : "…" },
      ]} /></div>
      {queue.error && <ErrorState error={queue.error} retry={queue.reload} />}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="flex flex-col gap-4 min-w-0">
          <section aria-label="Carts" className="panel divide-y divide-line">
            {queue.loading && !queue.data && <div className="p-4 space-y-3">{[1, 2, 3].map((i) => <div key={i} className="skeleton h-14" />)}</div>}
            {queue.data && open.length === 0 && <Empty art="check" title="Queue empty." body="New pick requests appear here as soon as the manager sends a project." />}
            {open.map((c) => {
              const picked = c.lines.filter((l: any) => l.qty_picked === l.qty_needed).length;
              return (
                <button key={c.cart_id} onClick={() => { setCartId(c.cart_id); setLineId(null); setResult(null); }} aria-pressed={c.cart_id === cartId}
                  className={cx("w-full text-left flex items-center gap-3 px-5 min-h-16 py-2 cursor-pointer first:rounded-t-lg last:rounded-b-lg", c.cart_id === cartId ? "bg-brand-tint shadow-[inset_3px_0_0_var(--brand)]" : "hover:bg-paper",
                    c.ticket_id && "border-l-4 border-l-blocked")}>
                  <span className="mono text-lg font-medium">{c.project_id}</span>
                  {c.ticket_id && <Chip kind="blocked">{c.ticket_id}</Chip>}
                  <span className="text-sm text-muted">{picked}/{c.lines.length} lines, {ago(c.created_at)}</span>
                </button>
              );
            })}
          </section>

          {cart && (
            <section aria-label={`Lines of ${cart.project_id}`} className="panel">
              <div className="flex items-center justify-between h-12 px-4 border-b border-line">
                <h2 className="font-semibold">Lines for <span className="mono">{cart.project_id}</span></h2>
                <span className="text-sm text-muted">Tap a line to request its slot</span>
              </div>
              <ul className="divide-y divide-line">
                {cart.lines.map((l: any) => {
                  const done = l.qty_picked === l.qty_needed && l.scan_ok;
                  return (
                    <li key={l.id}>
                      <button onClick={() => tapLine(l)} aria-pressed={l.id === lineId}
                        className={cx("w-full text-left grid grid-cols-[auto_1fr_auto] items-center gap-4 px-4 min-h-[76px] py-2.5 cursor-pointer",
                          l.id === lineId ? "bg-brand-tint shadow-[inset_3px_0_0_var(--brand)]" : "hover:bg-paper")}>
                        <PartImage sku={l.sku} size={60} />
                        <span className="min-w-0">
                          <span className="flex items-center gap-2"><span className="mono font-medium text-md">{l.sku}</span>
                            <span className="mono text-sm text-muted">slot {l.shelf_slot}</span></span>
                          <span className="block text-sm text-muted truncate">{l.name}, {l.brand}</span>
                        </span>
                        <span className="text-right">
                          <span className="block text-xl font-semibold tabular-nums leading-none">{l.qty_picked}<span className="text-muted text-md font-normal">/{l.qty_needed}</span></span>
                          {done ? <Chip kind="ok">Scanned</Chip> : <span className="text-xs text-muted">{l.unit}</span>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {queue.data?.recent?.length > 0 && (
            <section aria-label="Recently approved" className="panel">
              <h2 className="font-semibold h-11 flex items-center px-4 border-b border-line">Recently approved</h2>
              <ul className="divide-y divide-line">{queue.data.recent.slice(0, 5).map((c: any) => (
                <li key={c.cart_id} className="flex items-center gap-3 px-4 h-12">
                  <span className="mono">{c.project_id}</span><BoxSwatch color={c.box_color} />
                  <Link to={`/warehouse/label/${c.cart_id}`} className="ml-auto inline-flex items-center gap-1.5 text-brand hover:underline h-12"><Printer size={15} aria-hidden />Labels</Link>
                </li>))}</ul>
            </section>)}
        </div>

        <div className="flex flex-col gap-4 min-w-0 self-start w-full">
          <section aria-label="Pick action" className="panel p-4">
            {!line ? <p className="text-muted text-md py-4 text-center">{cart ? "Tap a line on the left to send its slot to the shelf." : "Choose a cart."}</p> : (
              <div className="flex flex-col gap-4">
                <div>
                  <p className="text-sm text-muted">Take from slot <span className="mono text-ink">{line.shelf_slot}</span></p>
                  <p className="text-lg font-semibold flex items-center gap-3"><PartImage sku={line.sku} size={88} /><span><span className="mono">{line.sku}</span> <span className="font-normal text-md">{line.name}</span></span></p>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <div role="radiogroup" aria-label="Direction" className="inline-flex rounded border border-line-strong overflow-hidden">
                    {(["retrieve", "add"] as const).map((d) => (
                      <button key={d} role="radio" aria-checked={dir === d} onClick={() => setDir(d)}
                        className={cx("h-12 px-5 text-md cursor-pointer", dir === d ? "bg-ink text-white" : "bg-surface hover:bg-paper")}>
                        {d === "retrieve" ? "Retrieve" : "Add back"}</button>))}
                  </div>
                  <div className="inline-flex items-center gap-2" aria-label="Quantity">
                    <Button size="lg" aria-label="Less" onClick={() => setQty((q) => Math.max(1, q - 1))} icon={<Minus size={18} aria-hidden />} />
                    <span className="mono text-xl w-12 text-center" aria-live="polite">{qty}</span>
                    <Button size="lg" aria-label="More" onClick={() => setQty((q) => q + 1)} icon={<Plus size={18} aria-hidden />} />
                  </div>
                </div>
                <div className="flex flex-wrap gap-3">
                  <CameraScan onCode={scan} disabled={!!busy} />
                  <Button size="lg" variant="primary" loading={busy === "scan"} icon={<ScanLine size={18} aria-hidden />} onClick={() => setScanOpen(true)}>Enter code</Button>
                </div>
                {err && !result && <ErrorState error={err} />}
              </div>
            )}
          </section>
          {shelf.data && <VirtualShelf warehouse={wh} slots={shelf.data.slots} ledSlots={shelf.data.led_slots} initial={shelf.data.state} result={result} />}
        </div>
      </div>

      {cart && (
        <div className="no-print fixed bottom-0 left-16 xl:left-56 right-0 bg-surface border-t border-line px-4 lg:px-6 py-3 flex items-center gap-4 z-20">
          <p className="hidden sm:block text-md"><span className="mono font-medium">{cart.project_id}</span>
            <span className="text-muted"> {cart.lines.filter((l: any) => l.qty_picked === l.qty_needed && l.scan_ok).length} of {cart.lines.length} lines scanned</span></p>
          <Button size="xl" variant="primary" className="sm:w-auto sm:ml-auto sm:min-w-[320px] h-16 text-lg" disabled={!allDone} onClick={() => setConfirm(true)}>
            Approve cart</Button>
        </div>
      )}

      <Dialog open={scanOpen} title="Enter the box code" onClose={() => setScanOpen(false)} wide>
        <p className="mb-3 text-muted">Choose the code printed on the box you are holding. It is checked against the lit slot.</p>
        <div className="grid sm:grid-cols-2 gap-2">
          {sortedCodes.map((c) => (
              <button key={c.sku} onClick={() => scan(c.qr)}
                className={cx("text-left rounded border px-3 min-h-14 py-2 cursor-pointer hover:bg-paper", c.sku === line?.sku ? "border-brand" : "border-line-strong")}>
                <span className="flex items-center gap-3"><PartImage sku={c.sku} size={56} /><span><span className="mono block">{c.qr}</span><span className="text-sm text-muted">{c.name}</span></span></span>
              </button>))}
        </div>
      </Dialog>

      <Dialog open={confirm} title={`Approve cart ${cart?.project_id ?? ""}`} onClose={() => setConfirm(false)}
        actions={<><Button size="lg" onClick={() => setConfirm(false)}>Keep picking</Button>
          <Button size="lg" variant="primary" loading={busy === "approve"} onClick={approve}>Approve and update stock</Button></>}>
        <p>Stock in {wh} goes down by the picked quantities (rule R02). Put the box ID and colour labels on the box next.</p>
      </Dialog>
    </div>
  );
}

/** Camera scan with the browser BarcodeDetector when available (Chrome on Android). */
function CameraScan({ onCode, disabled }: { onCode: (qr: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const supported = typeof window !== "undefined" && "BarcodeDetector" in window && !!navigator.mediaDevices;
  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null, stop = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        video.current!.srcObject = stream; await video.current!.play();
        const det = new (window as any).BarcodeDetector({ formats: ["qr_code"] });
        while (!stop) {
          const codes = await det.detect(video.current!);
          if (codes[0]) { onCode(codes[0].rawValue); setOpen(false); break; }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch { setMsg("Camera not available. Use Enter code."); }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [open]);
  return (
    <>
      <Button size="lg" disabled={disabled || !supported} title={supported ? undefined : "This device has no QR scanner. Use Enter code."}
        icon={<Camera size={18} aria-hidden />} onClick={() => setOpen(true)}>Scan with camera</Button>
      <Dialog open={open} title="Point the camera at the box QR" onClose={() => setOpen(false)}>
        <video ref={video} className="w-full rounded bg-ink aspect-video" muted playsInline />
        {msg && <p className="mt-2 text-blocked">{msg}</p>}
      </Dialog>
    </>
  );
}
