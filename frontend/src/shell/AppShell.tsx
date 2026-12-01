import {
  Archive, Bell, HardHat, MapPinned, Users as UsersIcon, Inbox, ShieldCheck, BoxesIcon, ClipboardList, Gauge, LayoutGrid, ListOrdered, LogOut, Map, PackageCheck, Plus,
  Route, Search, Settings2, ShoppingCart, Truck, Warehouse,
  UserRound,
} from "lucide-react";
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { Role, useAuth } from "../lib/auth";
import { ROLE_LABEL } from "../lib/domain";
import { LangSwitch } from "../lib/i18n";
import { ago, dayTime } from "../lib/format";
import { useLive, useLiveRefresh } from "../lib/live";
import { useFetch } from "../lib/useFetch";
import { Button, cx, useToast } from "../ui";

interface NavItem { to: string; label: string; icon: ReactNode; end?: boolean }
const I = (C: any) => <C size={18} strokeWidth={1.5} aria-hidden />;

export const NAV: Record<Role, NavItem[]> = {
  pm: [
    { to: "/pm", label: "Today", icon: I(LayoutGrid), end: true },
    { to: "/pm/requests", label: "Requests", icon: I(Inbox) },
    { to: "/pm/ranking", label: "Ranking", icon: I(ListOrdered) },
    { to: "/pm/regions", label: "Regions", icon: I(MapPinned) },
    { to: "/pm/dispatch", label: "Dispatch", icon: I(Route) },
    { to: "/pm/map", label: "Live map", icon: I(Map) },
    { to: "/pm/archive", label: "After-sales", icon: I(Archive) },
  ],
  wh1: [{ to: "/warehouse", label: "Pick queue", icon: I(PackageCheck), end: true },
    { to: "/warehouse/count", label: "Cycle count", icon: I(ClipboardList) }],
  wh2: [{ to: "/warehouse", label: "Pick queue", icon: I(PackageCheck), end: true },
    { to: "/warehouse/count", label: "Cycle count", icon: I(ClipboardList) }],
  purchasing: [
    { to: "/purchasing", label: "Stock runway", icon: I(Gauge), end: true },
    { to: "/purchasing/orders", label: "Orders", icon: I(ShoppingCart) },
    { to: "/purchasing/suppliers", label: "Suppliers", icon: I(BoxesIcon) },
    { to: "/purchasing/inventory", label: "Inventory", icon: I(ClipboardList) },
  ],
  crew: [{ to: "/crew", label: "Mission", icon: I(Truck), end: true }],
  commercial: [], hr: [{ to: "/hr", label: "People", icon: I(UsersIcon), end: true }],
  tech_eng: [{ to: "/visits", label: "Site visits", icon: I(HardHat), end: true }],
  tech_mgr: [{ to: "/reviews", label: "Technical reviews", icon: I(ShieldCheck), end: true }],
  admin: [{ to: "/admin/users", label: "Users", icon: I(UsersIcon), end: true },
    { to: "/admin/settings", label: "Settings", icon: I(Settings2) }],
  finance: [{ to: "/finance", label: "Payments", icon: I(Gauge), end: true }],
};

function WarehouseMark({ role }: { role: Role }) {
  if (role !== "wh1" && role !== "wh2") return null;
  const w1 = role === "wh1";
  return (
    <div className={cx("mx-3 mb-3 rounded-lg px-3 py-2.5 flex items-center gap-2 justify-center xl:justify-start", w1 ? "bg-w1 text-white" : "bg-w2 text-ink")}>
      <Warehouse size={18} strokeWidth={1.5} aria-hidden />
      <div className="leading-tight hidden xl:block">
        <p className="font-semibold">{w1 ? "Warehouse 1" : "Warehouse 2"}</p>
        <p className="text-xs opacity-90">{w1 ? "Heavy: panels, stones, aluminium" : "Small: inverters, breakers, cables"}</p>
      </div>
    </div>
  );
}

export default function AppShell() {
  const { user, logout } = useAuth();
  const { connected } = useLive();
  const nav = useNavigate();
  const [palette, setPalette] = useState(false);
  const items = NAV[user!.app_role];
  const crew = user!.app_role === "crew";
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette(true); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  return (
    <div className="min-h-dvh flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 panel px-3 py-2">Skip to main content</a>
      <nav aria-label="Main" className={cx("no-print sticky top-0 h-dvh w-[72px] xl:w-60 shrink-0 bg-surface flex-col shadow-[1px_0_0_var(--line)]", crew ? "hidden md:flex" : "flex")}>
        <div className="h-20 flex items-center gap-2.5 px-3 xl:px-6">
          <img src="/gpc-mark.png" alt="" className="h-9 w-auto mx-auto xl:mx-0" />
          <div className="hidden xl:block leading-none"><p className="text-lg font-semibold tracking-tight">GPC<span className="text-brand">Ops</span></p>
            <p className="text-xs text-muted mt-1">Green Power Company</p></div>
        </div>
        <div className="pt-1"><WarehouseMark role={user!.app_role} /></div>
        <ul className="flex flex-col gap-1 px-3">
          {items.map((it) => (
            <li key={it.to}>
              <NavLink to={it.to} end={it.end} title={it.label}
                className={({ isActive }) => cx("flex items-center gap-3 h-11 px-3 rounded-lg t-motion transition-colors justify-center xl:justify-start",
                  isActive ? "bg-brand-tint text-brand font-medium" : "text-ink/80 hover:bg-paper hover:text-ink")}>
                {it.icon}<span className="hidden xl:inline">{it.label}</span>
              </NavLink>
            </li>
          ))}
        </ul>
        <div className="mt-auto px-3 pb-4">
          <NavLink to="/account" title="My account" className="flex items-center gap-3 px-2 py-3 border-b border-line mb-2 rounded-lg hover:bg-paper">
            <span className="w-10 h-10 shrink-0 rounded-full bg-brand-tint text-brand grid place-items-center font-semibold mx-auto xl:mx-0" aria-hidden>
              {user!.name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>
            <div className="hidden xl:block min-w-0 leading-tight">
              <p className="font-medium truncate">{user!.name}</p>
              <p className="text-xs text-muted truncate">{ROLE_LABEL[user!.app_role]}, <span className="mono">{user!.employee_id}</span></p>
            </div>
          </NavLink>
          <button onClick={() => { logout(); nav("/login"); }} title="Sign out"
            className="w-full flex items-center gap-3 h-11 px-3 rounded-lg text-blocked hover:bg-blocked-bg justify-center xl:justify-start cursor-pointer">
            <LogOut size={18} strokeWidth={1.75} aria-hidden /><span className="hidden xl:inline font-medium">Sign out</span></button>
        </div>
      </nav>
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="no-print sticky top-0 z-20 h-16 bg-surface shadow-[0_1px_0_var(--line)] flex items-center gap-4 px-4 lg:px-8">
          {crew && <p className="md:hidden font-semibold">GPCOps Crew</p>}
          <button onClick={() => setPalette(true)}
            className={cx("ml-auto items-center gap-2 h-10 w-full max-w-sm px-3 rounded-lg bg-paper text-muted hover:text-ink cursor-pointer", crew ? "hidden md:flex" : "flex")}>
            <Search size={15} aria-hidden /><span className="flex-1 text-left">Search project ID or page</span>
            <kbd className="mono text-xs border border-line rounded px-1">Ctrl K</kbd>
          </button>
          <div className={cx("flex items-center gap-2 md:gap-3", crew && "ml-auto")}>
            <span className="hidden md:inline-flex items-center gap-1.5 text-sm text-muted" title="Live updates">
              <span className={cx("w-2 h-2 rounded-full", connected ? "bg-ok" : "bg-line-strong")} aria-hidden />
              {connected ? "Live" : "Offline"}
            </span>
            <LangSwitch />
            <Notifications />
            {crew && <Button variant="ghost" className="md:hidden px-2.5" title="Account" onClick={() => nav("/account")} icon={<UserRound size={18} aria-hidden />}><span className="sr-only">Account</span></Button>}
            {crew && <Button variant="ghost" className="md:hidden px-2.5" title="Sign out" onClick={() => { logout(); nav("/login"); }} icon={<LogOut size={18} aria-hidden />}><span className="sr-only">Sign out</span></Button>}
          </div>
        </header>
        <main id="main" className="flex-1 px-4 lg:px-8 py-7 min-w-0"><Outlet /></main>
        <footer className="no-print px-4 lg:px-8 py-3 text-xs text-muted flex flex-wrap gap-x-4 gap-y-1">
          <span>GPCOps · Green Power Company, Sfax</span>
          <span className="ml-auto">© 2026 GPC</span>
        </footer>
      </div>
      {palette && <Palette items={items} onClose={() => setPalette(false)} />}
    </div>
  );
}

function Notifications() {
  const { data, reload } = useFetch<any[]>("/notifications");
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const nav = useNavigate();
  useLiveRefresh(["notification"], reload);
  const { on } = useLive();
  const openN = async (n: any) => {
    setOpen(false);
    try { await api(`/notifications/${n.id}/read`, { body: {} }); } catch { /* still open the page */ }
    reload();
    if (n.link) nav(n.link);
  };
  useEffect(() => on("notification", (m) => toast({ title: m.title, body: m.body, kind: m.level === "info" ? "info" : m.level,
    action: m.link ? { label: "Open", run: () => openN(m) } : undefined })), []);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const unread = (data ?? []).filter((n) => !n.read).length;
  return (
    <div className="relative" ref={ref}>
      <Button variant="ghost" aria-label={`Notifications, ${unread} unread`} aria-expanded={open} onClick={() => setOpen(!open)}
        icon={<Bell size={18} strokeWidth={1.5} aria-hidden />}>
        {unread > 0 && <span className="mono text-xs bg-blocked text-white rounded px-1">{unread}</span>}
      </Button>
      {open && (
        <div className="fixed left-3 right-3 top-16 md:absolute md:left-auto md:right-0 md:top-auto mt-2 md:w-[380px] panel shadow-pop z-30">
          <div className="flex items-center justify-between h-11 px-4 border-b border-line">
            <p className="font-semibold">Notifications</p>
            <Button variant="ghost" onClick={async () => { await api("/notifications/read", { body: {} }); reload(); }}>Mark all read</Button>
          </div>
          <ul className="max-h-96 overflow-auto">
            {(data ?? []).length === 0 && <li className="p-4 text-muted">No notifications.</li>}
            {(data ?? []).map((n) => (
              <li key={n.id}>
                <button className={cx("w-full text-left px-4 py-2.5 border-b border-line hover:bg-paper cursor-pointer", !n.read && "bg-brand-tint/40")}
                  onClick={() => openN(n)} title={dayTime(n.ts)}>
                  <p className={cx("text-sm flex items-start gap-2", !n.read && "font-medium")}>
                    {!n.read && <span className="w-2 h-2 rounded-full bg-brand mt-1.5 shrink-0" aria-label="unread" />}<span>{n.title}</span></p>
                  <p className="text-xs text-muted">{n.body}</p>
                  <p className="text-xs text-muted mt-0.5"><time dateTime={n.ts}>{dayTime(n.ts)}</time> · {ago(n.ts)}</p>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Palette({ items, onClose }: { items: NavItem[]; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const nav = useNavigate();
  const { user } = useAuth();
  const results = useMemo(() => {
    const pages = items.map((it) => ({ label: it.label, hint: "Page", go: it.to }));
    const extra = user!.app_role === "pm" ? [{ label: "New request", hint: "Action", go: "/pm/requests?new=1" }] : [];
    const id = q.trim().toUpperCase();
    const proj = user!.app_role === "pm" && /^A?\d{1,5}$/.test(id)
      ? [{ label: `Open project ${id.startsWith("A") ? id : "A" + id.padStart(5, "0")}`, hint: "Project", go: `/pm/projects/${id.startsWith("A") ? id : "A" + id.padStart(5, "0")}` }] : [];
    return [...proj, ...[...pages, ...extra].filter((r) => r.label.toLowerCase().includes(q.toLowerCase()))];
  }, [q, items]);
  const go = (to: string) => { nav(to); onClose(); };
  return (
    <div className="fixed inset-0 z-50 bg-ink/30 flex items-start justify-center pt-[12vh] px-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Command palette" className="w-full max-w-lg panel shadow-pop">
        <div className="flex items-center gap-2 px-3 border-b border-line">
          <Search size={16} className="text-muted" aria-hidden />
          <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setI(0); }} placeholder="Type a project ID (141) or a page"
            aria-label="Search" className="h-12 flex-1 bg-transparent outline-none text-md"
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") setI((x) => Math.min(x + 1, results.length - 1));
              if (e.key === "ArrowUp") setI((x) => Math.max(x - 1, 0));
              if (e.key === "Enter" && results[i]) go(results[i].go);
            }} />
        </div>
        <ul className="max-h-80 overflow-auto py-1" role="listbox">
          {results.map((r, k) => (
            <li key={r.go} role="option" aria-selected={k === i}>
              <button onMouseEnter={() => setI(k)} onClick={() => go(r.go)}
                className={cx("w-full flex items-center justify-between px-4 h-10 cursor-pointer", k === i && "bg-brand-tint")}>
                <span className="flex items-center gap-2">{r.hint === "Action" && <Plus size={14} aria-hidden />}{r.label}</span>
                <span className="text-xs text-muted">{r.hint}</span>
              </button>
            </li>
          ))}
          {results.length === 0 && <li className="px-4 py-3 text-muted">No match. Try a project number like 141.</li>}
        </ul>
      </div>
    </div>
  );
}
