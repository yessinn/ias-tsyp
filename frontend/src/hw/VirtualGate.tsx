// Digital twin of the RFID gate at the W1 door. Each button sends only a UID, like the real reader (appendix A).
import { CheckCircle2, CreditCard, OctagonX, Package, Truck } from "lucide-react";
import { useState } from "react";
import { api, ApiError } from "../lib/api";
import { useFetch } from "../lib/useFetch";
import { Button, cx } from "../ui";

export default function VirtualGate({ refs, onLoaded, compact }: { refs?: string[]; onLoaded?: () => void; compact?: boolean }) {
  const tags = useFetch<any[]>("/gate/tags");
  const [scanned, setScanned] = useState<string[]>([]);
  const [fb, setFb] = useState<{ result: string; msg: string; missing?: string[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const list = (tags.data ?? []).filter((t) => !refs || refs.includes(t.ref));
  const tap = async (t: any) => {
    setBusy(t.uid);
    try {
      const r = await api<any>("/gate/scan", { body: { uid: t.uid } });
      setScanned((s) => [...new Set([...s, t.ref])]);
      setFb(r);
      if (r.result === "ok") { setScanned([]); onLoaded?.(); }
    } catch (e) { setFb({ result: "reject", msg: (e as ApiError).message }); } finally { setBusy(null); }
  };
  const Icon = { employee: CreditCard, vehicle: Truck, kit: Package } as const;
  return (
    <div className={cx("rounded-lg border-2 border-ink/80 bg-surface", compact ? "p-3" : "p-4")}>
      <p className="text-sm font-medium">Gate check</p>
      <p className="text-xs text-muted mb-3">Tap each card or tag as it passes the gate: every crew card, the truck tag, then the kit tag.</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {list.map((t) => {
          const I = Icon[t.kind as keyof typeof Icon] ?? CreditCard;
          const done = scanned.includes(t.ref);
          return (
            <Button key={t.uid} size="lg" loading={busy === t.uid} onClick={() => tap(t)} className={cx("justify-start", done && "border-ok bg-ok-bg")}
              icon={done ? <CheckCircle2 size={18} className="text-ok" aria-hidden /> : <I size={18} aria-hidden />}>
              <span className="mono">{t.ref}</span>
            </Button>
          );
        })}
      </div>
      {fb && (
        <div role="status" className={cx("mt-3 rounded px-3 py-2 flex gap-2 items-start",
          fb.result === "ok" ? "bg-ok text-white" : fb.result === "reject" ? "bg-blocked text-white" : "bg-paper border border-line")}>
          {fb.result === "ok" ? <CheckCircle2 size={18} className="shrink-0 mt-0.5" aria-hidden /> : fb.result === "reject" ? <OctagonX size={18} className="shrink-0 mt-0.5" aria-hidden /> : null}
          <span>{fb.msg}</span>
        </div>
      )}
    </div>
  );
}
