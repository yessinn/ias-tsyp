// Dispatch (M3) in the logistics style: stat strip, week calendar of trips, trip cards with vehicle photo,
// crew avatars and "W1 → site" tracks, a details drawer with the planner's reasons, fleet and crew panels.
import { ChevronLeft, ChevronRight, Route, Truck, Users, Wrench, CircleSlash } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../../lib/api";
import { STATE_LABEL } from "../../lib/domain";
import { day, isoDay, num, time, tnd } from "../../lib/format";
import { useLiveRefresh } from "../../lib/live";
import { useFetch } from "../../lib/useFetch";
import { VehicleImage } from "../../parts/PartImage";
import { Avatar, Button, Chip, cx, Dialog, Drawer, Empty, ErrorState, Field, PageHeader, Reasons, Select, useToast } from "../../ui";
import { CardHeader, StatStrip, Track } from "../../ui/dash";
import { now, nowMs } from "../../lib/clock";

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
function monday(d: Date) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
function nextWeekday() { const d = new Date(nowMs() + 864e5); while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1); return isoDay(d); }

function groupTrips(trips: any[]) {
  const g: Record<string, any[]> = {};
  trips.forEach((t) => (g[t.trip_id] ??= []).push(t));
  return Object.entries(g).map(([id, legs]) => ({ id, legs, d0: legs[0], proposed: legs.every((l) => l.status === "proposed") }));
}

/** Seven /dispatch/day calls for the visible week (real data, no extra endpoint). */
function useWeek(start: Date, bump: number) {
  const days = Array.from({ length: 7 }, (_, i) => isoDay(new Date(start.getTime() + i * 864e5)));
  const res = days.map((d) => useFetch<any>(`/dispatch/day/${d}?w=${bump}`)); // eslint-disable-line react-hooks/rules-of-hooks
  return days.map((d, i) => ({ day: d, trips: groupTrips(res[i].data?.trips ?? []), loading: res[i].loading }));
}

export default function Dispatch() {
  const [sp, setSp] = useSearchParams();
  const dayStr = sp.get("day") ?? nextWeekday();
  const [bump, setBump] = useState(0);
  const week = useWeek(monday(new Date(dayStr + "T00:00:00")), bump);
  const res = useFetch<any>("/dispatch/resources");
  const toast = useToast();
  const [plan, setPlan] = useState<any>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [brk, setBrk] = useState(false);
  const [brkV, setBrkV] = useState("V03");
  const refresh = () => setBump((b) => b + 1);
  useLiveRefresh(["project"], refresh);

  const today = week.find((w) => w.day === dayStr);
  const trips = today?.trips ?? [];
  const trip = trips.find((t) => t.id === open) ?? null;
  const call = async (key: string, fn: () => Promise<any>, ok?: string) => {
    setBusy(key); setErr(null);
    try { const r = await fn(); if (ok) toast({ kind: "ok", title: ok }); refresh(); return r; }
    catch (e) { setErr(e as ApiError); } finally { setBusy(null); }
  };
  const propose = (force: string[] = []) => call("plan", async () => setPlan(await api("/dispatch/propose", { body: { day: dayStr, force } })));
  const shift = (days: number) => { const d = new Date(dayStr + "T00:00:00"); d.setDate(d.getDate() + days); setPlan(null); setSp({ day: isoDay(d) }); };

  const off = (rows: any[], key: string) => new Set(rows.filter((u) => u.date_from <= dayStr && dayStr <= u.date_to).map((u) => u[key]));
  const vOff = res.data ? off(res.data.vehicle_unavailability, "vehicle_id") : new Set();
  const eOff = res.data ? off(res.data.employee_unavailability, "employee_id") : new Set();
  const busyVeh = new Set(trips.filter((t) => !t.proposed).map((t) => t.d0.vehicle_id));
  const busyCrew = new Set(trips.filter((t) => !t.proposed).flatMap((t) => t.d0.crew.map((c: any) => c.employee_id)));
  const vehicles: any[] = res.data?.vehicles ?? [];
  const crew: any[] = res.data?.crew ?? [];
  const deferred = plan ? Object.entries(plan.deferred) as [string, string[]][] : [];
  const weekLabel = useMemo(() => `${day(week[0].day)} – ${day(week[6].day)}`, [week[0].day]);

  return (
    <div className="max-w-[1500px] flex flex-col gap-5">
      <PageHeader title="Dispatch" context="Vehicles and crews per trip, planned by OR-Tools (M3)."
        action={<Button variant="primary" size="lg" icon={<Route size={17} aria-hidden />} loading={busy === "plan"} onClick={() => propose()}>Plan {day(dayStr)}</Button>} />
      {err && <ErrorState error={err} />}

      <StatStrip items={[
        { icon: <Truck size={20} aria-hidden />, label: `Trips on ${day(dayStr)}`, value: today?.loading ? "…" : trips.length },
        { icon: <Route size={20} aria-hidden />, label: "Vehicles free", value: res.data ? `${vehicles.filter((v) => !vOff.has(v.vehicle_id) && !busyVeh.has(v.vehicle_id)).length} / ${vehicles.length}` : "…" },
        { icon: <Users size={20} aria-hidden />, label: "Crew free", value: res.data ? `${crew.filter((c) => !eOff.has(c.employee_id) && !busyCrew.has(c.employee_id)).length} / ${crew.length}` : "…" },
        { icon: <CircleSlash size={20} aria-hidden />, label: "Deferred by planner", value: plan ? deferred.length : "–", tone: deferred.length ? "risk" : undefined },
      ]} />

      <section className="panel" aria-label="Week calendar">
        <div className="flex items-center justify-between px-5 h-14">
          <div className="flex items-center gap-2">
            <Button variant="ghost" aria-label="Previous week" onClick={() => shift(-7)} icon={<ChevronLeft size={18} aria-hidden />} />
            <h2 className="font-semibold min-w-[170px] text-center">{weekLabel}</h2>
            <Button variant="ghost" aria-label="Next week" onClick={() => shift(7)} icon={<ChevronRight size={18} aria-hidden />} />
          </div>
          <div className="hidden md:flex items-center gap-4 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-risk-bg border border-risk" />Proposed</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-brand-tint border border-brand" />Approved</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-ok-bg border border-ok" />Done</span>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-px bg-line border-t border-line rounded-b-lg overflow-hidden">
          {week.map((w, i) => (
            <button key={w.day} onClick={() => { setPlan(null); setSp({ day: w.day }); }} aria-pressed={w.day === dayStr}
              className={cx("text-left bg-surface min-h-[120px] p-2.5 flex flex-col gap-1.5 cursor-pointer hover:bg-paper", w.day === dayStr && "bg-brand-tint/0 shadow-[inset_0_0_0_2px_var(--brand)]", i > 4 && "bg-paper")}>
              <span className="flex items-baseline justify-between"><span className="text-xs text-muted">{DOW[i]}</span>
                <span className={cx("text-sm font-semibold w-7 h-7 grid place-items-center rounded-full", w.day === isoDay(now()) && "bg-brand text-white")}>{+w.day.slice(8)}</span></span>
              {w.trips.slice(0, 3).map((t) => (
                <span key={t.id} className={cx("text-xs rounded px-1.5 py-1 border truncate mono",
                  t.proposed ? "bg-risk-bg border-risk text-risk" : t.legs.every((l) => l.status === "done") ? "bg-ok-bg border-ok text-ok" : "bg-brand-tint border-brand text-brand")}>
                  {t.d0.vehicle_id} · {t.legs.map((l) => l.project_id.slice(-3)).join("+")}</span>
              ))}
              {w.trips.length > 3 && <span className="text-xs text-brand">+{w.trips.length - 3} more</span>}
            </button>
          ))}
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-[1.7fr_1fr]">
        <div className="flex flex-col gap-5 min-w-0">
          <section className="panel" aria-label={`Trips on ${day(dayStr)}`}>
            <CardHeader title={`Trips on ${day(dayStr)}`} count={trips.length} />
            {today && !today.loading && trips.length === 0 && <Empty art="truck" title="No trip planned for this day." body="Press Plan to let the planner propose vehicles and crews." />}
            {trips.map((t) => (
              <article key={t.id} className="border-t border-line px-5 py-4 grid md:grid-cols-[150px_1fr] gap-x-5 gap-y-3">
                <button onClick={() => setOpen(t.id)} className="rounded-lg bg-paper overflow-hidden h-24 grid place-items-center cursor-pointer hover:ring-2 hover:ring-brand" aria-label={`Open trip ${t.id}`}>
                  <VehicleImage id={t.d0.vehicle_id} alt={t.d0.vehicle} className="h-24 w-full" />
                </button>
                <div className="min-w-0 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <button onClick={() => setOpen(t.id)} className="mono font-semibold hover:text-brand cursor-pointer">{t.id}</button>
                    <span className="text-sm">{t.d0.vehicle} <span className="mono text-muted">{t.d0.plate}</span></span>
                    <span className="ml-auto">{t.proposed ? <Chip kind="risk">Proposed</Chip> : <Chip kind="brand">Approved</Chip>}</span>
                  </div>
                  {t.legs.map((l) => (
                    <Track key={l.id} from={`W1 ${time(t.d0.planned_departure)}`} to={`${l.project_id} ${l.town}`}
                      pct={l.state === "ON_SITE" || l.state === "INSTALLED" ? 100 : l.state === "LOADED" ? 50 : 0}
                      note={`${STATE_LABEL[l.state]}, ${l.kwp} kWp`} eta={`back ${time(t.d0.planned_return)}`} />
                  ))}
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="flex -space-x-1">{t.d0.crew.map((c: any) => <Avatar key={c.employee_id} name={c.name} size={34} ring />)}</span>
                    <span className="text-sm text-muted">{num(t.d0.km)} km · {tnd(t.d0.cost_tnd)}</span>
                    <Button className="ml-auto" variant="ghost" onClick={() => setOpen(t.id)}>Why?</Button>
                    {t.proposed && <Button variant="primary" loading={busy === t.id} disabled={t.legs.some((l) => l.state !== "MERGED")}
                      title={t.legs.some((l) => l.state !== "MERGED") ? "Approve once both warehouse carts are merged" : undefined}
                      onClick={() => call(t.id, async () => { for (const l of t.legs) await api(`/dispatch/${l.project_id}/approve`, { body: {} }); }, `Trip ${t.id} approved`)}>Approve trip</Button>}
                  </div>
                </div>
              </article>
            ))}
          </section>

          {deferred.length > 0 && (
            <section className="panel" aria-label="Deferred by the planner">
              <CardHeader title="Deferred by the planner" count={deferred.length} />
              {deferred.map(([pid, why]) => (
                <div key={pid} className="border-t border-line px-5 py-4">
                  <div className="flex items-center justify-between gap-3 mb-2">
                    <Link to={`/pm/projects/${pid}`} className="mono font-medium text-brand hover:underline">{pid}</Link>
                    <Button loading={busy === "plan"} onClick={() => propose([pid])}>Override and plan</Button>
                  </div>
                  <Reasons kind="risk" items={why} />
                </div>
              ))}
            </section>
          )}
        </div>

        <div className="flex flex-col gap-5 min-w-0">
          <section className="panel" aria-label="Fleet">
            <CardHeader title="Fleet" action={<Button icon={<Wrench size={15} aria-hidden />} onClick={() => setBrk(true)}>Report breakdown</Button>} />
            {vehicles.map((v) => (
              <div key={v.vehicle_id} className="flex items-center gap-3 px-5 py-2.5 border-t border-line">
                <span className="w-20 h-12 rounded-md bg-paper overflow-hidden grid place-items-center shrink-0"><VehicleImage id={v.vehicle_id} alt={`${v.brand} ${v.model}`} className="h-12 w-20" /></span>
                <span className="min-w-0 flex-1"><span className="block font-medium truncate">{v.brand} {v.model}</span>
                  <span className="block text-xs text-muted">{num(v.max_payload_kg)} kg · {v.max_persons} seats{v.type === "truck" ? " · licence C" : ""}</span></span>
                {vOff.has(v.vehicle_id) ? <Chip kind="blocked">Unavailable</Chip> : busyVeh.has(v.vehicle_id) ? <Chip kind="brand">On a trip</Chip> : <Chip kind="ok">Free</Chip>}
              </div>
            ))}
          </section>
          <section className="panel" aria-label="Field crew">
            <CardHeader title="Field crew" />
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
              {crew.map((c) => (
                <div key={c.employee_id} className="flex items-center gap-3 px-5 py-2.5 border-t border-line">
                  <Avatar name={c.name} size={34} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{c.name}</span>
                    <span className="block text-xs text-muted">{[c.is_driver && `Driver ${c.licence}`, c.electrician_certified && "Electrician"].filter(Boolean).join(" · ") || "Installer"}</span></span>
                  {eOff.has(c.employee_id) ? <Chip kind="blocked">Off</Chip> : busyCrew.has(c.employee_id) ? <Chip kind="brand">Trip</Chip> : null}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      <Drawer open={!!trip} title={trip ? `Trip ${trip.id}` : ""} onClose={() => setOpen(null)}
        footer={trip?.proposed && <>
          <Button onClick={() => call(trip.id + "r", async () => { for (const l of trip.legs) await api(`/dispatch/${l.project_id}/reject`, { body: { reason: "Rejected by manager" } }); setOpen(null); }, `Trip ${trip.id} rejected`)}>Reject</Button>
          <Button variant="primary" disabled={trip.legs.some((l) => l.state !== "MERGED")} loading={busy === trip.id}
            onClick={() => call(trip.id, async () => { for (const l of trip.legs) await api(`/dispatch/${l.project_id}/approve`, { body: {} }); setOpen(null); }, `Trip ${trip.id} approved`)}>Approve trip</Button></>}>
        {trip && (
          <div className="flex flex-col gap-5">
            <div className="rounded-lg bg-paper overflow-hidden grid place-items-center"><VehicleImage id={trip.d0.vehicle_id} alt={trip.d0.vehicle} className="h-40 w-full" /></div>
            <div className="grid grid-cols-3 gap-3 text-sm">
              <div><p className="text-muted">Vehicle</p><p className="font-medium">{trip.d0.vehicle}</p><p className="mono text-muted">{trip.d0.plate}</p></div>
              <div><p className="text-muted">Departs</p><p className="font-medium">{day(trip.d0.date)}, {time(trip.d0.planned_departure)}</p><p className="text-muted">back {time(trip.d0.planned_return)}</p></div>
              <div><p className="text-muted">Distance and cost</p><p className="font-medium">{num(trip.d0.km)} km</p><p className="text-muted">{tnd(trip.d0.cost_tnd)}</p></div>
            </div>
            <div>
              <h3 className="text-sm font-medium mb-2">Crew</h3>
              <ul className="flex flex-col gap-2">{trip.d0.crew.map((c: any) => (
                <li key={c.employee_id} className="flex items-center gap-3"><Avatar name={c.name} size={36} />
                  <span className="flex-1">{c.name}</span>{c.is_driver && <Chip kind="brand">Driver</Chip>}</li>))}</ul>
            </div>
            <div>
              <h3 className="text-sm font-medium mb-2">Projects</h3>
              <div className="flex flex-col gap-3">{trip.legs.map((l: any) => (
                <Link key={l.id} to={`/pm/projects/${l.project_id}`} className="rounded-lg border border-line p-3 hover:border-brand">
                  <p><span className="mono font-medium">{l.project_id}</span> {l.town}, {l.kwp} kWp</p>
                  <p className="text-sm text-muted">{STATE_LABEL[l.state]}</p></Link>))}</div>
            </div>
            <div>
              <h3 className="text-sm font-medium mb-2">Why this plan</h3>
              <Reasons kind="ok" items={trip.d0.reason.split(/(?<=\.)\s+/).filter(Boolean).map((s: string) => s.replace(/>=/g, "≥").replace(/<=/g, "≤"))} />
            </div>
          </div>
        )}
      </Drawer>

      <Dialog open={brk} title={`Report a breakdown on ${day(dayStr)}`} onClose={() => setBrk(false)}
        actions={<><Button onClick={() => setBrk(false)}>Cancel</Button>
          <Button variant="primary" loading={busy === "brk"} onClick={async () => {
            const r = await call("brk", () => api("/dispatch/breakdown", { body: { vehicle_id: brkV, day: dayStr, reason: "breakdown" } }));
            if (r) { setBrk(false); res.reload(); toast({ kind: "risk", title: `${brkV} blocked for ${day(dayStr)}`, body: `${r.affected.length} project(s) re-planned. Approve the new proposal.` }); setPlan(r); }
          }}>Block vehicle and re-plan</Button></>}>
        <p className="mb-3 text-muted">Trips of this vehicle that have not left are cancelled and planned again with the other vehicles.</p>
        <Field label="Vehicle" htmlFor="bv"><Select id="bv" value={brkV} onChange={(e) => setBrkV(e.target.value)}>
          {vehicles.map((v) => <option key={v.vehicle_id} value={v.vehicle_id}>{v.vehicle_id} {v.brand} {v.model} ({v.plate_fake})</option>)}</Select></Field>
      </Dialog>
    </div>
  );
}
