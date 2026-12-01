// Inventory location view. The physical shelf LEDs light in the warehouse; this screen only marks which slot
// was requested (from the same gpc/{wh}/led/set and led/clear messages) and never imitates the lights.
// Slot states come from real stock: empty, in stock, low (below minimum), requested.
import { useEffect, useState } from "react";
import { useLive } from "../lib/live";
import PartImage from "../parts/PartImage";
import { cx } from "../ui";

export interface Slot { led_index: number; sku: string; shelf_slot: string; name: string; stock_qty?: number; min_stock?: number; unit?: string }
interface LedState { req_id?: string; slots?: number[]; color?: string; mode?: "solid" | "blink"; ttl_s?: number }

export default function VirtualShelf({ warehouse, slots, ledSlots, initial, result }: {
  warehouse: "W1" | "W2"; slots: Slot[]; ledSlots: number; initial?: LedState; result?: { ok: boolean; text: string } | null;
}) {
  const [led, setLed] = useState<LedState>(initial ?? {});
  const { on } = useLive();
  useEffect(() => setLed(initial ?? {}), [initial?.req_id]);
  useEffect(() => on("hardware", (m) => {
    if (m.topic === `gpc/${warehouse.toLowerCase()}/led/set`) setLed(m.payload);
    if (m.topic === `gpc/${warehouse.toLowerCase()}/led/clear`) setLed({});
  }), [warehouse]);
  useEffect(() => {
    if (!led.ttl_s || led.ttl_s > 30) return;
    const t = setTimeout(() => setLed({}), led.ttl_s * 1000);
    return () => clearTimeout(t);
  }, [led.req_id]);

  const bySlot = new Map(slots.map((s) => [s.led_index, s]));
  const lit = new Set(led.slots ?? []);
  const litSlot = slots.find((s) => lit.has(s.led_index));
  const low = slots.filter((s) => s.stock_qty !== undefined && s.min_stock !== undefined && s.stock_qty < s.min_stock).length;
  const used = slots.length;
  const perCol = 10;
  const cols = Math.ceil(ledSlots / perCol);
  // Racks holding stock are drawn slot by slot; fully empty racks are grouped as free storage.
  const usedRacks = Array.from({ length: cols }, (_, c) => c).filter((c) =>
    slots.some((s) => Math.ceil(s.led_index / perCol) === c + 1) || (led.slots ?? []).some((i) => Math.ceil(i / perCol) === c + 1));
  const freeRacks = Array.from({ length: cols }, (_, c) => c).filter((c) => !usedRacks.includes(c));
  const seg = [
    { label: "In stock", n: used - low, cls: "bg-brand-tint text-brand" },
    { label: "Low", n: low, cls: "bg-risk-bg text-risk" },
    { label: "Empty", n: ledSlots - used, cls: "bg-paper text-muted" },
  ];

  return (
    <div className="panel p-4" role="group" aria-label={`Shelf ${warehouse}`}>
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-semibold">Inventory location view</h2>
        <span className="text-sm text-muted" aria-live="polite">
          {litSlot ? <>Requested: <span className="mono text-ink">{litSlot.shelf_slot}</span> · sent to the shelf</> : "No slot requested"}
        </span>
      </div>
      <div className="flex h-8 rounded-md overflow-hidden text-xs font-medium mb-2" aria-label="Slot occupancy">
        {seg.filter((x) => x.n > 0).map((x) => (
          <div key={x.label} className={cx("grid place-items-center tabular-nums", x.cls)} style={{ width: `${(x.n / ledSlots) * 100}%` }}>
            {x.n} / {Math.round((x.n / ledSlots) * 100)}%</div>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted mb-3">
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-paper border border-line" />Empty</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm border-2 border-brand" />In stock</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-risk-bg border-2 border-risk" />Low</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm border-2 border-ink" />Requested</span>
      </div>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${usedRacks.length}, minmax(0, 1fr))${freeRacks.length ? " minmax(90px, .6fr)" : ""}` }}>
        {usedRacks.map((c) => (
          <div key={c} className="rounded-lg bg-paper p-1.5">
            <p className="text-xs text-center text-muted mb-1">Rack {c + 1}</p>
            <div className="flex flex-col gap-1">
              {Array.from({ length: perCol }).map((__, r) => {
                const idx = c * perCol + r + 1;
                if (idx > ledSlots) return null;
                const s = bySlot.get(idx);
                const on = lit.has(idx);
                const isLow = s && s.stock_qty !== undefined && s.min_stock !== undefined && s.stock_qty < s.min_stock;
                return (
                  <div key={idx} title={s ? `${s.shelf_slot} ${s.sku}: ${s.stock_qty ?? "?"} ${s.unit ?? ""}` : `Slot ${idx} empty`}
                    aria-current={on ? "location" : undefined}
                    className={cx("relative h-10 rounded-md flex items-center gap-1.5 px-1.5 overflow-hidden",
                      !s && !on && "border border-dashed border-line",
                      s && !on && (isLow ? "bg-risk-bg border-2 border-risk" : "bg-surface border border-brand"),
                      on && "bg-surface border-2 border-ink")}>
                    <span className="mono text-xs w-5 shrink-0 text-muted">{idx}</span>
                    {s && <PartImage sku={s.sku} size={28} className="hidden sm:inline-grid" />}
                    {s && <span className={cx("mono text-xs leading-tight truncate text-ink", on && "font-semibold")}>{s.sku}</span>}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        {freeRacks.length > 0 && (
          <div className="rounded-lg bg-paper border border-dashed border-line grid place-items-center text-center p-3">
            <p className="text-sm text-muted">Free storage<br /><span className="text-ink font-medium">Racks {freeRacks[0] + 1}{freeRacks.length > 1 ? `–${freeRacks[freeRacks.length - 1] + 1}` : ""}</span>
              <br />{freeRacks.length * perCol} slots</p>
          </div>
        )}
      </div>
      {result && (
        <p role="status" className={cx("mt-3 rounded-lg px-4 py-3 font-medium text-md border", result.ok ? "bg-ok-bg text-ok border-ok/30" : "bg-paper text-ink border-line-strong")}>{result.text}</p>
      )}
    </div>
  );
}
