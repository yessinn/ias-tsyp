// Base components. Every interactive one has default, hover, focus, active, disabled, loading and error states.
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, Circle, Loader2, OctagonX, Warehouse, X } from "lucide-react";
import {
  ButtonHTMLAttributes, createContext, Fragment, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, useCallback,
  useContext, useEffect, useId, useMemo, useRef, useState,
} from "react";
import { ApiError } from "../lib/api";
import { BOX_COLORS, STATE_LABEL } from "../lib/domain";
import { nowMs } from "../lib/clock";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
export { cx };

// ---------------------------------------------------------------- Button
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost" | "success";
  size?: "md" | "lg" | "xl";
  loading?: boolean;
  icon?: ReactNode;
};
export function Button({ variant = "secondary", size = "md", loading, icon, children, className, disabled, ...rest }: BtnProps) {
  const v = {
    primary: "bg-brand text-white hover:bg-brand-ink active:bg-brand-ink border border-brand",
    secondary: "bg-surface text-ink border border-line-strong hover:bg-paper active:bg-line",
    danger: "bg-blocked text-white border border-blocked hover:opacity-90",
    ghost: "bg-transparent text-ink border border-transparent hover:bg-line/50",
    success: "bg-success text-white border border-success hover:bg-success-ink",
  }[variant];
  const s = { md: "h-9 px-3.5 text-base gap-1.5", lg: "h-12 px-5 text-md gap-2", xl: "h-14 px-6 text-md gap-2 w-full rounded-xl" }[size];
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx("inline-flex items-center justify-center rounded font-medium whitespace-nowrap select-none",
        "transition-colors t-motion disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer", v, s, className)}
    >
      {loading ? <Loader2 className="animate-spin" size={size === "md" ? 14 : 18} strokeWidth={1.5} aria-hidden /> : icon}
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- Status chip (icon + text, never colour alone)
export type ChipKind = "ok" | "risk" | "blocked" | "neutral" | "w1" | "w2" | "brand";
export function Chip({ kind = "neutral", children, className }: { kind?: ChipKind; children: ReactNode; className?: string }) {
  const styles: Record<ChipKind, string> = {
    ok: "bg-ok-bg text-ok", risk: "bg-risk-bg text-risk", blocked: "bg-blocked-bg text-blocked",
    neutral: "bg-paper text-muted border border-line", w1: "bg-w1 text-white", w2: "bg-w2 text-ink",
    brand: "bg-brand-tint text-brand-ink",
  };
  const Icon = { ok: CheckCircle2, risk: AlertTriangle, blocked: OctagonX, neutral: Circle, w1: Warehouse, w2: Warehouse,
    brand: Circle }[kind];
  return (
    <span className={cx("inline-flex items-center gap-1 h-6 px-2 rounded text-sm font-medium whitespace-nowrap", styles[kind], className)}>
      <Icon size={13} strokeWidth={1.75} aria-hidden />
      {children}
    </span>
  );
}

export function WarehouseChip({ wh }: { wh: string }) {
  return <Chip kind={wh === "W1" ? "w1" : "w2"}>{wh === "W1" ? "W1 heavy" : "W2 small"}</Chip>;
}

export function StateLabel({ state, ticket }: { state: string; ticket?: string | null }) {
  if (ticket) return <Chip kind="blocked">Ticket {ticket}</Chip>;
  return <span className="text-sm text-muted">{STATE_LABEL[state] ?? state}</span>;
}

export function BoxSwatch({ color, size = 12 }: { color?: string | null; size?: number }) {
  if (!color) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <span aria-hidden className="inline-block rounded-sm border border-ink/20" style={{ width: size, height: size, background: BOX_COLORS[color] }} />
      <span className="capitalize">{color}</span>
    </span>
  );
}

// ---------------------------------------------------------------- Layout pieces
export function PageHeader({ title, context, action, meta }: { title: ReactNode; context?: ReactNode; action?: ReactNode; meta?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-5">
      <div className="min-w-0">
        <h1 className="text-xl leading-tight tracking-tight">{title}</h1>
        {context && <p className="text-muted mt-1 max-w-[70ch]">{context}</p>}
      </div>
      <div className="flex items-center gap-3">{meta}{action}</div>
    </header>
  );
}

export function Panel({ title, action, children, className, bodyClass, id }: { title?: ReactNode; action?: ReactNode;
  children: ReactNode; className?: string; bodyClass?: string; id?: string }) {
  return (
    <section className={cx("panel", className)} aria-labelledby={title && id ? id : undefined}>
      {title && (
        <div className="flex items-center justify-between gap-3 min-h-14 px-5 py-2">
          <h2 id={id} className="text-md font-semibold truncate">{title}</h2>
          {action}
        </div>
      )}
      <div className={cx(bodyClass ?? "px-5 pb-5")}>{children}</div>
    </section>
  );
}

export function Progress({ value, className, label }: { value: number; className?: string; label?: string }) {
  return (
    <div className={cx("flex items-center gap-2", className)}>
      <div className="h-1 flex-1 bg-line rounded-full overflow-hidden" role="progressbar" aria-valuenow={value}
        aria-valuemin={0} aria-valuemax={100} aria-label={label ?? "Progress"}>
        <div className="h-full bg-brand rounded-full transition-[width] t-motion" style={{ width: `${value}%` }} />
      </div>
      <span className="mono text-xs text-muted w-9 text-right">{value}%</span>
    </div>
  );
}

// ---------------------------------------------------------------- Form fields
export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: string; error?: string;
  children: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-sm font-medium">{label}</label>
      {children}
      {error ? <p className="text-sm text-blocked flex items-center gap-1"><OctagonX size={13} aria-hidden />{error}</p>
        : hint ? <p className="text-sm text-muted">{hint}</p> : null}
    </div>
  );
}
const inputCls = "h-9 px-2.5 rounded border border-line-strong bg-surface text-base placeholder:text-muted " +
  "focus:border-brand focus:outline-none focus-visible:outline-2 disabled:opacity-40 aria-[invalid=true]:border-blocked";
export function Input(p: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={cx(inputCls, p.className)} />;
}
export function Select(p: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...p} className={cx(inputCls, "pr-7", p.className)} />;
}

// ---------------------------------------------------------------- Empty and error states (line illustrations drawn here)
const ART: Record<string, ReactNode> = {
  board: (<g><rect x="8" y="14" width="18" height="38" rx="2" /><rect x="31" y="14" width="18" height="26" rx="2" />
    <rect x="54" y="14" width="18" height="32" rx="2" /><path d="M12 22h10M35 22h10M58 22h10" /></g>),
  box: (<g><path d="M14 26l26-12 26 12-26 12z" /><path d="M14 26v24l26 12 26-12V26" /><path d="M40 38v24" /></g>),
  truck: (<g><rect x="8" y="22" width="38" height="24" rx="2" /><path d="M46 30h12l8 9v7H46z" />
    <circle cx="20" cy="50" r="5" /><circle cx="56" cy="50" r="5" /></g>),
  chart: (<g><path d="M10 58h60" /><rect x="16" y="38" width="9" height="20" /><rect x="32" y="26" width="9" height="32" />
    <rect x="48" y="44" width="9" height="14" /></g>),
  check: (<g><circle cx="40" cy="36" r="22" /><path d="M29 36l8 8 15-16" /></g>),
  sun: (<g><circle cx="40" cy="30" r="10" /><path d="M40 10v6M40 44v6M20 30h6M54 30h6M26 16l4 4M50 40l4 4M54 16l-4 4M30 40l-4 4" />
    <path d="M14 62l12-10h28l12 10z" /></g>),
};
export function Empty({ art = "box", title, body, action }: { art?: keyof typeof ART | string; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center text-center py-10 px-6 gap-2">
      <svg width="80" height="68" viewBox="0 0 80 68" fill="none" stroke="var(--muted)" strokeWidth="1.5"
        strokeLinejoin="round" strokeLinecap="round" aria-hidden>{ART[art] ?? ART.box}</svg>
      <p className="font-medium mt-1">{title}</p>
      {body && <p className="text-muted max-w-[46ch]">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, retry }: { error: ApiError | Error; retry?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-3 p-4 rounded border border-blocked/40 bg-blocked-bg text-blocked">
      <OctagonX size={18} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden />
      <div className="flex-1">
        <p className="font-medium">{error.message}</p>
        {"reasons" in error && (error as ApiError).reasons?.length > 0 && (
          <ul className="mt-1 list-disc pl-4 text-sm">{(error as ApiError).reasons.map((r) => <li key={r}>{r}</li>)}</ul>
        )}
      </div>
      {retry && <Button size="md" onClick={retry}>Try again</Button>}
    </div>
  );
}

export function Reasons({ items, kind = "blocked" }: { items: string[]; kind?: "blocked" | "risk" | "ok" }) {
  const Icon = kind === "ok" ? CheckCircle2 : kind === "risk" ? AlertTriangle : OctagonX;
  const color = kind === "ok" ? "text-ok" : kind === "risk" ? "text-risk" : "text-blocked";
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((r) => (
        <li key={r} className="flex gap-2"><Icon size={15} strokeWidth={1.75} className={cx("mt-0.5 shrink-0", color)} aria-hidden /><span>{r}</span></li>
      ))}
    </ul>
  );
}

export function SkeletonRows({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <>{Array.from({ length: rows }).map((_, i) => (
      <tr key={i} className="h-10 border-b border-line">{Array.from({ length: cols }).map((__, j) => (
        <td key={j} className="px-3"><div className="skeleton h-3" style={{ width: `${40 + ((i * 7 + j * 13) % 50)}%` }} /></td>
      ))}</tr>
    ))}</>
  );
}

// ---------------------------------------------------------------- Table (sortable, sticky header, keyboard rows)
export interface Col<T> { key: string; label: string; render?: (r: T) => ReactNode; sort?: (r: T) => string | number;
  align?: "left" | "right"; className?: string }
export function Table<T>({ cols, rows, rowKey, loading, empty, onRowClick, caption, initialSort, maxHeight }: {
  cols: Col<T>[]; rows: T[] | null; rowKey: (r: T) => string | number; loading?: boolean; empty?: ReactNode;
  onRowClick?: (r: T) => void; caption?: string; initialSort?: { key: string; dir: 1 | -1 }; maxHeight?: string;
}) {
  const [sort, setSort] = useState(initialSort ?? null);
  const sorted = useMemo(() => {
    if (!rows || !sort) return rows ?? [];
    const c = cols.find((x) => x.key === sort.key);
    if (!c?.sort) return rows;
    return [...rows].sort((a, b) => { const x = c.sort!(a), y = c.sort!(b); return (x < y ? -1 : x > y ? 1 : 0) * sort.dir; });
  }, [rows, sort, cols]);
  return (
    <div className="overflow-auto" style={{ maxHeight }}>
      <table className="w-full border-collapse text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className="sticky top-0 z-10 bg-paper">
          <tr className="border-y border-line">
            {cols.map((c) => {
              const active = sort?.key === c.key;
              return (
                <th key={c.key} scope="col" aria-sort={active ? (sort!.dir === 1 ? "ascending" : "descending") : undefined}
                  className={cx("h-9 px-3 font-medium text-muted whitespace-nowrap", c.align === "right" ? "text-right" : "text-left", c.className)}>
                  {c.sort ? (
                    <button className="inline-flex items-center gap-1 hover:text-ink cursor-pointer"
                      onClick={() => setSort({ key: c.key, dir: active && sort!.dir === 1 ? -1 : 1 })}>
                      {c.label}{active && (sort!.dir === 1 ? <ArrowUp size={12} aria-hidden /> : <ArrowDown size={12} aria-hidden />)}
                    </button>
                  ) : c.label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {loading && !rows ? <SkeletonRows cols={cols.length} /> : sorted.length === 0 ? (
            <tr><td colSpan={cols.length}>{empty ?? <Empty title="Nothing here yet." />}</td></tr>
          ) : sorted.map((r) => (
            <tr key={rowKey(r)} tabIndex={onRowClick ? 0 : undefined}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              onKeyDown={onRowClick ? (e) => { if (e.key === "Enter") onRowClick(r); } : undefined}
              className={cx("h-12 border-b border-line last:border-b-0", onRowClick && "cursor-pointer hover:bg-paper focus-visible:bg-brand-tint")}>
              {cols.map((c) => (
                <td key={c.key} className={cx("px-3 py-1.5", c.align === "right" && "text-right", c.className)}>
                  {c.render ? c.render(r) : String((r as any)[c.key] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- Dialog (focus trap, Esc closes)
export function Dialog({ open, title, onClose, children, actions, wide }: { open: boolean; title: string; onClose: () => void;
  children: ReactNode; actions?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    const focusables = () => Array.from(el.querySelectorAll<HTMLElement>("button,input,select,textarea,a[href],[tabindex='0']")).filter((x) => !x.hasAttribute("disabled"));
    (focusables()[1] ?? focusables()[0])?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab") {
        const f = focusables(); if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); prev?.focus(); };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/30" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={id}
        className={cx("bg-surface rounded-lg shadow-pop border border-line w-full flex flex-col max-h-[90dvh]", wide ? "max-w-2xl" : "max-w-md")}>
        <div className="flex items-center justify-between h-12 px-4 border-b border-line">
          <h2 id={id} className="text-md font-semibold">{title}</h2>
          <Button variant="ghost" onClick={onClose} aria-label="Close dialog" icon={<X size={16} aria-hidden />} />
        </div>
        <div className="p-4 overflow-auto">{children}</div>
        {actions && <div className="flex justify-end gap-2 px-4 py-3 border-t border-line">{actions}</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Toasts
interface Toast { id: number; title: string; body?: string; kind?: "ok" | "risk" | "blocked" | "info"; action?: { label: string; run: () => void } }
const ToastCtx = createContext<(t: Omit<Toast, "id">) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = nowMs() + Math.random();
    setItems((x) => [...x.slice(-3), { ...t, id }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 6000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-4 left-4 z-[60] flex flex-col gap-2 w-[min(380px,calc(100vw-2rem))]" role="status" aria-live="polite">
        {items.map((t) => {
          const Icon = t.kind === "blocked" ? OctagonX : t.kind === "risk" ? AlertTriangle : CheckCircle2;
          const color = t.kind === "blocked" ? "text-blocked" : t.kind === "risk" ? "text-risk" : t.kind === "ok" ? "text-ok" : "text-brand";
          return (
            <div key={t.id} className="panel shadow-pop px-3 py-2.5 flex gap-2.5 items-start">
              <Icon size={16} strokeWidth={1.75} className={cx("mt-0.5 shrink-0", color)} aria-hidden />
              <div className="flex-1 min-w-0"><p className="font-medium">{t.title}</p>{t.body && <p className="text-sm text-muted">{t.body}</p>}</div>
              {t.action && <Button variant="ghost" onClick={t.action.run}>{t.action.label}</Button>}
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

// ---------------------------------------------------------------- Stepper
export interface Step { label: string; detail?: ReactNode; done?: boolean; current?: boolean }
export function Stepper({ steps, vertical }: { steps: Step[]; vertical?: boolean }) {
  return (
    <ol className={cx("flex", vertical ? "flex-col gap-0" : "flex-row flex-wrap gap-x-1 gap-y-2")}>
      {steps.map((s, i) => (
        <li key={s.label} className={cx("flex gap-2.5", vertical ? "items-start" : "items-center")} aria-current={s.current ? "step" : undefined}>
          <div className={cx("flex", vertical ? "flex-col items-center self-stretch" : "items-center")}>
            <span className={cx("grid place-items-center rounded-full shrink-0 w-6 h-6 text-xs font-medium border",
              s.done ? "bg-brand border-brand text-white" : s.current ? "border-brand text-brand bg-brand-tint" : "border-line-strong text-muted bg-surface")}>
              {s.done ? <CheckCircle2 size={14} strokeWidth={2} aria-hidden /> : i + 1}
            </span>
            {vertical && i < steps.length - 1 && <span className={cx("w-px flex-1 min-h-4", s.done ? "bg-brand" : "bg-line")} />}
          </div>
          <div className={cx(vertical ? "pb-4" : "pr-3")}>
            <p className={cx("text-sm", s.current ? "font-semibold" : s.done ? "" : "text-muted")}>{s.label}</p>
            {s.detail && <p className="text-xs text-muted">{s.detail}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

// ---------------------------------------------------------------- Tabs
export function Tabs({ tabs, value, onChange }: { tabs: { key: string; label: string; count?: number }[]; value: string; onChange: (k: string) => void }) {
  return (
    <div role="tablist" className="flex gap-1 border-b border-line overflow-x-auto"
      onKeyDown={(e) => {
        const i = tabs.findIndex((t) => t.key === value);
        if (e.key === "ArrowRight") onChange(tabs[(i + 1) % tabs.length].key);
        if (e.key === "ArrowLeft") onChange(tabs[(i - 1 + tabs.length) % tabs.length].key);
      }}>
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} tabIndex={value === t.key ? 0 : -1} onClick={() => onChange(t.key)}
          className={cx("h-10 px-3 -mb-px border-b-2 whitespace-nowrap cursor-pointer t-motion transition-colors",
            value === t.key ? "border-brand text-ink font-medium" : "border-transparent text-muted hover:text-ink")}>
          {t.label}{t.count !== undefined && <span className="ml-1.5 mono text-xs text-muted">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Key/value list
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
      {items.map(([k, v]) => (<Fragment key={k}><dt className="text-muted">{k}</dt><dd className="min-w-0">{v}</dd></Fragment>))}
    </dl>
  );
}

// ---------------------------------------------------------------- Drawer (right side panel, focus trap, Esc closes)
export function Drawer({ open, title, onClose, children, footer }: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("button")?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); prev?.focus(); };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-ink/25" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside ref={ref} role="dialog" aria-modal="true" aria-labelledby={id}
        className="absolute right-0 top-0 h-full w-full max-w-[520px] bg-surface shadow-pop flex flex-col animate-[drawer_.18s_ease-out]">
        <div className="flex items-center justify-between h-16 px-6 border-b border-line">
          <h2 id={id} className="text-lg font-semibold">{title}</h2>
          <Button variant="ghost" onClick={onClose} aria-label="Close panel" icon={<X size={18} aria-hidden />} />
        </div>
        <div className="flex-1 overflow-auto p-6">{children}</div>
        {footer && <div className="flex justify-between gap-3 px-6 py-4 border-t border-line">{footer}</div>}
      </aside>
    </div>
  );
}

export function Avatar({ name, size = 32, ring }: { name: string; size?: number; ring?: boolean }) {
  const ini = name.split(" ").map((w) => w[0]).slice(0, 2).join("");
  return (
    <span title={name} aria-label={name} role="img" style={{ width: size, height: size, fontSize: size * 0.38 }}
      className={cx("inline-grid place-items-center rounded-full bg-brand-tint text-brand font-semibold shrink-0", ring && "ring-2 ring-white")}>{ini}</span>
  );
}
