// Dashboard building blocks in the light logistics style: stat strip, progress ring, area chart, list rows, track.
import { ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { cx } from ".";

/** Number that counts to its new value (300 ms); static under reduced motion. */
export function CountUp({ value }: { value: ReactNode }) {
  const [shown, setShown] = useState(value);
  const prev = useRef<number | null>(null);
  useEffect(() => {
    if (typeof value !== "number" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setShown(value); return; }
    const from = prev.current ?? 0, to = value, t0 = performance.now();
    prev.current = value;
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 300);
      setShown(Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{shown}</>;
}

export function StatStrip({ items }: { items: { icon: ReactNode; label: string; value: ReactNode; to?: string; hint?: string; tone?: "risk" | "blocked" }[] }) {
  return (
    <div className="panel grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-line">
      {items.map((s) => (
        <div key={s.label} className="flex items-center gap-4 px-5 py-4">
          <span className={cx("w-11 h-11 rounded-xl grid place-items-center shrink-0",
            s.tone === "blocked" ? "bg-blocked-bg text-blocked" : s.tone === "risk" ? "bg-risk-bg text-risk" : "bg-brand-tint text-brand")}>{s.icon}</span>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-muted truncate" title={s.hint}>{s.label}</p>
            <p className="text-xl font-semibold leading-tight tabular-nums"><CountUp value={s.value} /></p>
          </div>
          {s.to && <Link to={s.to} className="text-sm text-brand hover:underline whitespace-nowrap self-start mt-1">View all</Link>}
        </div>
      ))}
    </div>
  );
}

export function ProgressRing({ value, size = 36, stroke = 4, label }: { value: number; size?: number; stroke?: number; label?: string }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} role="img" aria-label={label ?? `${value}% done`} className="shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--brand)" strokeWidth={stroke} strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: "stroke-dashoffset var(--motion) ease-out" }} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontSize={size * 0.28} fontWeight="600" fill="var(--ink)">{value}</text>
    </svg>
  );
}

/** Area chart with hover tooltip (exact value). Y axis starts at zero. */
export function AreaChart({ points, height = 200, unit }: { points: { label: string; value: number }[]; height?: number; unit: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(560);
  useEffect(() => {  // draw at the real pixel width so text stays 11–13 px
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const H = height, padL = 32, padB = 26, padT = 12;
  const max = Math.max(4, ...points.map((p) => p.value));
  const step = Math.ceil(max / 4);
  const top = step * 4;
  const x = (i: number) => padL + (i * (W - padL - 8)) / Math.max(1, points.length - 1);
  const y = (v: number) => padT + (1 - v / top) * (H - padT - padB);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i)} ${y(p.value)}`).join(" ");
  return (
    <div ref={box} className="w-full"><svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block" role="img"
      aria-label={`${unit}: ${points.map((p) => `${p.label} ${p.value}`).join(", ")}`} onMouseLeave={() => setHover(null)}>
      {[0, 1, 2, 3, 4].map((k) => (
        <g key={k}><line x1={padL} x2={W - 8} y1={y(k * step)} y2={y(k * step)} stroke="var(--line)" strokeDasharray={k ? "3 4" : "0"} />
          <text x={padL - 8} y={y(k * step)} textAnchor="end" dominantBaseline="central" fontSize="12" fill="var(--muted)">{k * step}</text></g>
      ))}
      <path d={`${line} L${x(points.length - 1)} ${y(0)} L${x(0)} ${y(0)} Z`} fill="var(--brand)" opacity=".12" />
      <path d={line} fill="none" stroke="var(--brand)" strokeWidth="2" strokeLinejoin="round" />
      {points.map((p, i) => (
        <g key={p.label}>
          <rect x={x(i) - 12} y={padT} width="24" height={H - padT - padB} fill="transparent" onMouseEnter={() => setHover(i)} />
          <circle cx={x(i)} cy={y(p.value)} r={hover === i ? 5 : 3} fill="#fff" stroke="var(--brand)" strokeWidth="2" />
          {i % Math.ceil(points.length / 6) === 0 && <text x={x(i)} y={H - 6} textAnchor="middle" fontSize="12" fill="var(--muted)">{p.label}</text>}
        </g>
      ))}
      {hover !== null && (
        <g transform={`translate(${Math.min(Math.max(x(hover), padL + 36), W - 44)} ${Math.max(y(points[hover].value) - 44, 4)})`}>
          <rect x="-38" width="76" height="34" rx="8" fill="var(--ink)" />
          <text y="15" textAnchor="middle" fontSize="13" fontWeight="600" fill="#fff">{points[hover].value} {unit}</text>
          <text y="28" textAnchor="middle" fontSize="10" fill="#C9CDD6">{points[hover].label}</text>
        </g>
      )}
    </svg></div>
  );
}

export function ListRow({ icon, tone, title, sub, right, to }: { icon: ReactNode; tone?: "brand" | "risk" | "blocked" | "ok"; title: ReactNode;
  sub?: ReactNode; right?: ReactNode; to?: string }) {
  const body = (
    <>
      <span className={cx("w-9 h-9 rounded-lg grid place-items-center shrink-0", { brand: "bg-brand-tint text-brand", risk: "bg-risk-bg text-risk",
        blocked: "bg-blocked-bg text-blocked", ok: "bg-ok-bg text-ok" }[tone ?? "brand"])}>{icon}</span>
      <span className="min-w-0 flex-1"><span className="block truncate font-medium">{title}</span>{sub && <span className="block text-sm text-muted truncate">{sub}</span>}</span>
      {right && <span className="text-sm text-right shrink-0">{right}</span>}
    </>
  );
  const cls = "flex items-center gap-3 px-5 py-3 border-b border-line last:border-0";
  return to ? <Link to={to} className={cx(cls, "hover:bg-paper")}>{body}</Link> : <div className={cls}>{body}</div>;
}

/** "From → to" shipment track with progress and ETA (reference style). */
export function Track({ from, to, pct, note, eta }: { from: string; to: string; pct: number; note?: string; eta?: string }) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-1">
      {note && <p className="text-xs text-muted col-span-2">{note}</p>}
      <div>
        <div className="relative h-1.5 rounded-full bg-line">
          <div className="absolute inset-y-0 left-0 rounded-full bg-ink" style={{ width: `${pct}%`, transition: "width var(--motion) ease-out" }} />
          <span className="absolute -top-[3px] w-3 h-3 rounded-sm bg-brand border-2 border-white" style={{ left: `calc(${pct}% - 6px)` }} aria-hidden />
        </div>
        <div className="flex justify-between text-sm mt-1.5"><span>{from}</span><span className="font-medium">{to}</span></div>
      </div>
      {eta && <p className="text-sm text-muted whitespace-nowrap">{eta}</p>}
    </div>
  );
}

export function CardHeader({ title, count, action }: { title: string; count?: number; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between h-14 px-5">
      <h2 className="text-md font-semibold flex items-center gap-2">{title}
        {count !== undefined && <span className="text-xs font-semibold bg-brand text-white rounded-full px-2 py-0.5 tabular-nums">{count}</span>}</h2>
      {action}
    </div>
  );
}
