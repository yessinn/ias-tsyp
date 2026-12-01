// Manager dashboard (reference style: stat strip, chart + map, task lists, shipment tracks, pipeline board).
// Every number comes from the API; nothing is invented.
import { AlertTriangle, CalendarClock, OctagonX, Package, Plus, ShoppingCart, Truck, Workflow } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BOARD, STATE_LABEL } from "../../lib/domain";
import { day, isoDay, time } from "../../lib/format";
import { useLiveRefresh } from "../../lib/live";
import { useFetch } from "../../lib/useFetch";
import { BoxSwatch, Button, Chip, cx, Empty, ErrorState, PageHeader } from "../../ui";
import { AreaChart, CardHeader, ListRow, ProgressRing, StatStrip, Track } from "../../ui/dash";
import MapView, { MapPoint } from "../../ui/MapView";
import { useFlip } from "../../ui/useFlip";
import { now, nowMs } from "../../lib/clock";

export interface Card { project_id: string; client_name: string; town: string; state: string; progress_pct: number; kwp: number;
  launch_date: string | null; requested_date: string | null; payment_pct: number; steg_status: string; box_color: string | null;
  ticket_id: string | null; state_since: string; lat: number; lon: number; km: number }

const FIELD = ["DISPATCH_APPROVED", "LOADED", "ON_SITE"];

function weekStart(d: Date) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }

function attention(cards: Card[]) {
  const out: { tone: "blocked" | "risk"; title: string; sub: string; pid: string }[] = [];
  const days = (iso: string) => Math.floor((nowMs() - new Date(iso).getTime()) / 864e5);
  for (const c of cards) {
    if (c.ticket_id) out.push({ tone: "blocked", pid: c.project_id, title: `${c.project_id} · incident ${c.ticket_id}`, sub: "Re-pick in progress" });
    if (c.state === "ACCEPTED" && c.steg_status !== "approved") out.push({ tone: "blocked", pid: c.project_id, title: `${c.project_id} · STEG pending`, sub: "Cannot go to the warehouses (R11)" });
    if (c.state === "MERGED") out.push({ tone: "risk", pid: c.project_id, title: `${c.project_id} · ready`, sub: "Kit merged, needs a dispatch" });
    if (c.state === "DATE_PROPOSED" && days(c.state_since) >= 2) out.push({ tone: "risk", pid: c.project_id, title: `${c.project_id} · waiting ${days(c.state_since)} d`, sub: "Accept or delay the launch date" });
  }
  return out.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "blocked" ? -1 : 1));
}

function BoardCard({ c }: { c: Card }) {
  return (
    <Link to={`/pm/projects/${c.project_id}`} data-pid={c.project_id} data-flip={c.project_id}
      className={cx("block bg-surface rounded-lg p-3 shadow-card border border-transparent hover:border-brand/40 t-motion transition-colors",
        c.ticket_id && "border-l-4 border-l-blocked")}>
      <div className="flex items-center gap-3">
        <ProgressRing value={c.progress_pct} label={`${c.project_id} ${c.progress_pct}% done`} />
        <div className="min-w-0 flex-1">
          <p className="mono font-medium leading-tight">{c.project_id}</p>
          <p className="text-sm truncate">{c.client_name}</p>
        </div>
        {c.ticket_id ? <Chip kind="blocked">{c.ticket_id}</Chip> : <BoxSwatch color={c.box_color} />}
      </div>
      <div className="mt-2.5 flex items-center justify-between text-xs text-muted">
        <span className="truncate">{c.town}, {c.kwp} kWp</span>
        <span className="whitespace-nowrap">{c.launch_date ? day(c.launch_date) : "No date"}</span>
      </div>
    </Link>
  );
}

export default function Today() {
  const today = isoDay(now());
  const projects = useFetch<Card[]>("/projects?scope=active");
  const mapData = useFetch<any>("/map");
  const trips = useFetch<any>(`/dispatch/day/${today}`);
  const forecast = useFetch<any[]>("/purchasing/forecast");
  const done = useFetch<any[]>("/archive");
  const nav = useNavigate();
  const [stage, setStage] = useState<string | null>(null);
  const [allCards, setAllCards] = useState(false);
  const [allAlerts, setAllAlerts] = useState(false);
  useLiveRefresh(["project", "notification"], () => { projects.reload(); mapData.reload(); trips.reload(); });

  const cards = projects.data ?? [];
  const inFlow = cards.filter((c) => !["NEW", "DATE_PROPOSED"].includes(c.state));
  const tripIds = new Set((trips.data?.trips ?? []).filter((t: any) => t.status !== "proposed").map((t: any) => t.trip_id));
  const toOrder = (forecast.data ?? []).filter((r) => r.reorder_qty > 0);
  const incidents = cards.filter((c) => c.ticket_id);
  const alerts = useMemo(() => attention(cards), [cards]);
  const field = cards.filter((c) => FIELD.includes(c.state));
  const upcoming = cards.filter((c) => c.launch_date && c.launch_date >= today && !FIELD.includes(c.state))
    .sort((a, b) => (a.launch_date! < b.launch_date! ? -1 : 1)).slice(0, 5);

  const weekly = useMemo(() => {
    const start = weekStart(new Date(nowMs() - 11 * 7 * 864e5));
    const buckets = Array.from({ length: 12 }, (_, i) => ({ d: new Date(start.getTime() + i * 7 * 864e5), value: 0 }));
    for (const p of done.data ?? []) {
      if (!p.launch_date) continue;
      const i = Math.floor((weekStart(new Date(p.launch_date)).getTime() - start.getTime()) / (7 * 864e5));
      if (i >= 0 && i < 12) buckets[i].value++;
    }
    return buckets.map((b) => ({ label: `${b.d.getDate()} ${b.d.toLocaleString("en", { month: "short" })}`, value: b.value }));
  }, [done.data]);
  const totalDone = weekly.reduce((s, w) => s + w.value, 0);

  const vehicles: any[] = mapData.data?.vehicles ?? [];
  const numbered = [...field, ...cards.filter((c) => c.state === "MERGED")];
  const points: MapPoint[] = [
    ...(mapData.data?.warehouses ?? []).map((w: any) => ({ id: w.warehouse_id, lat: w.lat, lon: w.lon, kind: w.warehouse_id === "W1" ? "w1" : "w2", label: `${w.warehouse_id} ${w.name}` })),
    ...cards.filter((c) => !numbered.includes(c)).map((c) => ({ id: c.project_id, lat: c.lat, lon: c.lon, kind: "done" as const, label: `${c.project_id} ${c.town}`,
      onClick: () => nav(`/pm/projects/${c.project_id}`) })),
    ...numbered.map((c, i) => ({ id: c.project_id, lat: c.lat, lon: c.lon, kind: "project" as const, num: i + 1, label: `${i + 1}. ${c.project_id} ${c.town} (${STATE_LABEL[c.state]})`,
      onClick: () => nav(`/pm/projects/${c.project_id}`) })),
    ...vehicles.map((v) => ({ id: v.vehicle_id, lat: v.lat, lon: v.lon, kind: "vehicle" as const, label: `${v.plate} → ${v.project_id}, ${v.phase}` })),
  ];
  const w1 = mapData.data?.warehouses?.find((w: any) => w.warehouse_id === "W1");
  const lines = w1 ? field.map((c) => ({ from: [w1.lat, w1.lon] as [number, number], to: [c.lat, c.lon] as [number, number], dashed: c.state === "DISPATCH_APPROVED" })) : [];
  const stageOf = (c: Card) => BOARD.findIndex((b) => b.states.includes(c.state));
  // Pipeline order: the most advanced cards first, so a card visibly moves when its stage changes.
  const shown = (stage ? cards.filter((c) => BOARD.find((b) => b.key === stage)!.states.includes(c.state)) : cards)
    .slice().sort((a, b) => stageOf(b) - stageOf(a) || b.progress_pct - a.progress_pct || (a.project_id < b.project_id ? 1 : -1));
  const flipRef = useFlip<HTMLDivElement>(shown.map((c) => `${c.project_id}:${c.state}`).join(",") + stage + allCards);

  return (
    <div className="max-w-[1500px] flex flex-col gap-5">
      <PageHeader title="Dashboard" context={day(now())}
        action={<Button variant="primary" size="lg" icon={<Plus size={17} aria-hidden />} onClick={() => nav("/pm/requests?new=1")}>New request</Button>} />
      {projects.error && <ErrorState error={projects.error} retry={projects.reload} />}

      <StatStrip items={[
        { icon: <Workflow size={20} aria-hidden />, label: "Cards in flow", value: projects.data ? inFlow.length : "…", to: "#board", hint: "Accepted up to installed" },
        { icon: <Truck size={20} aria-hidden />, label: "Trips today", value: trips.data ? tripIds.size : "…", to: "/pm/dispatch" },
        { icon: <ShoppingCart size={20} aria-hidden />, label: "Items to order", value: forecast.data ? toOrder.length : "…", tone: toOrder.length ? "risk" : undefined, hint: "Reorder proposal (M4)" },
        { icon: <OctagonX size={20} aria-hidden />, label: "Open incidents", value: projects.data ? incidents.length : "…", tone: incidents.length ? "blocked" : undefined },
      ]} />

      <div className="grid gap-5 xl:grid-cols-[1fr_1.15fr]">
        <section className="panel" aria-label="Installations per week">
          <CardHeader title="Installations per week" action={<span className="text-sm text-muted">{totalDone} in 12 weeks</span>} />
          <div className="px-4 pb-4">{done.data ? <AreaChart points={weekly} unit="installs" height={262} /> : <div className="skeleton h-56" />}</div>
        </section>
        <section className="panel overflow-hidden" aria-label="Map">
          <CardHeader title="Live map" action={<Link to="/pm/map" className="text-sm text-brand hover:underline">Open</Link>} />
          <div className="px-3 pb-3"><MapView points={points} lines={lines} height={262} zoom={10} center={[34.76, 10.74]} /></div>
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <section className="panel" aria-label="Needs attention">
          <CardHeader title="Needs attention" count={alerts.length}
            action={alerts.length > 4 && <button className="text-sm text-brand hover:underline cursor-pointer" onClick={() => setAllAlerts(!allAlerts)}>{allAlerts ? "Show less" : "See all"}</button>} />
          {projects.data && alerts.length === 0 && <Empty art="check" title="Nothing blocked or waiting." />}
          {alerts.slice(0, allAlerts ? undefined : 4).map((a) => (
            <ListRow key={a.title} to={`/pm/projects/${a.pid}`} tone={a.tone}
              icon={a.tone === "blocked" ? <OctagonX size={17} aria-hidden /> : <AlertTriangle size={17} aria-hidden />} title={a.title} sub={a.sub} />
          ))}
        </section>
        <section className="panel" aria-label="Upcoming launches">
          <CardHeader title="Upcoming launches" count={upcoming.length} action={<Link to="/pm/ranking" className="text-sm text-brand hover:underline">Ranking</Link>} />
          {projects.data && upcoming.length === 0 && <Empty art="board" title="No launch date proposed." />}
          {upcoming.map((c) => (
            <ListRow key={c.project_id} to={`/pm/projects/${c.project_id}`} icon={<CalendarClock size={17} aria-hidden />}
              title={<span><span className="mono">{c.project_id}</span> · {c.town}</span>} sub={STATE_LABEL[c.state]}
              right={<span className="text-brand font-medium">{day(c.launch_date)}</span>} />
          ))}
        </section>
      </div>

      <section className="panel" aria-label="In the field">
        <CardHeader title="In the field" count={field.length} action={<Chip kind="brand">Live GPS</Chip>} />
        {projects.data && field.length === 0 && <Empty art="truck" title="No crew on the road." />}
        <div className="divide-y divide-line">
          {field.map((c) => {
            const v = vehicles.find((x) => x.project_id === c.project_id);
            const pct = c.state === "ON_SITE" ? 100 : v ? Math.round(v.progress * 100) : 0;
            const note = c.state === "DISPATCH_APPROVED" ? "Waiting for the gate check at W1" : c.state === "LOADED" ? (v ? "On the road" : "Loaded, not departed") : "On site, installing";
            return (
              <div key={c.project_id} className="grid md:grid-cols-[200px_1fr] gap-x-6 gap-y-2 items-center px-5 py-4">
                <Link to={`/pm/projects/${c.project_id}`} className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-lg bg-brand-tint text-brand grid place-items-center shrink-0"><Package size={17} aria-hidden /></span>
                  <span className="min-w-0"><span className="mono block font-medium">{c.project_id}</span><span className="text-sm text-muted truncate block">{c.client_name}</span></span>
                </Link>
                <Track from="W1 Sfax" to={c.town} pct={pct} note={note} eta={v ? `${v.plate}` : c.launch_date ? day(c.launch_date) : undefined} />
              </div>
            );
          })}
        </div>
      </section>

      <section id="board" className="flex flex-col gap-3" aria-label="Card board">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-md font-semibold mr-2">Pipeline</h2>
          <button onClick={() => setStage(null)} aria-pressed={!stage}
            className={cx("h-9 px-3.5 rounded-full text-sm cursor-pointer", !stage ? "bg-ink text-white" : "bg-surface shadow-card hover:bg-paper")}>All {cards.length}</button>
          {BOARD.map((b) => {
            const n = cards.filter((c) => b.states.includes(c.state)).length;
            return (
              <button key={b.key} onClick={() => setStage(stage === b.key ? null : b.key)} aria-pressed={stage === b.key}
                className={cx("h-9 px-3.5 rounded-full text-sm cursor-pointer inline-flex items-center gap-2", stage === b.key ? "bg-brand text-white" : "bg-surface shadow-card hover:bg-paper")}>
                {b.label}<span className={cx("tabular-nums font-semibold", stage === b.key ? "text-white" : "text-brand")}>{n}</span></button>
            );
          })}
        </div>
        <div ref={flipRef} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {projects.loading && !projects.data && [1, 2, 3, 4].map((i) => <div key={i} className="skeleton h-24" />)}
          {shown.slice(0, allCards ? undefined : 9).map((c) => <BoardCard key={c.project_id} c={c} />)}
        </div>
        {shown.length > 9 && <Button className="self-center" onClick={() => setAllCards(!allCards)}>{allCards ? "Show fewer" : `Show all ${shown.length} cards`}</Button>}
      </section>
      <p className="sr-only">Updated {time(now().toISOString())}</p>
    </div>
  );
}
