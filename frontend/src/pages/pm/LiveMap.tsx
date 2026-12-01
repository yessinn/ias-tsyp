// Live map: large map with floating vehicle cards (photo, plate, W1 → site track), refreshed every 3 s.
import { MapPinned, Navigation, Timer, Truck } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { STATE_LABEL } from "../../lib/domain";
import { useFetch } from "../../lib/useFetch";
import { VehicleImage } from "../../parts/PartImage";
import { Chip, cx, ErrorState, PageHeader } from "../../ui";
import { StatStrip, Track } from "../../ui/dash";
import MapView, { MapPoint } from "../../ui/MapView";

export default function LiveMap() {
  const { data, error, reload } = useFetch<any>("/map");
  const nav = useNavigate();
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => { const t = setInterval(reload, 3000); return () => clearInterval(t); }, [reload]);
  const vehicles: any[] = data?.vehicles ?? [];
  const projects: any[] = data?.projects ?? [];
  const w1 = data?.warehouses.find((w: any) => w.warehouse_id === "W1");
  const waiting = projects.filter((p) => p.state === "DISPATCH_APPROVED" || (p.state === "LOADED" && !vehicles.some((v) => v.project_id === p.project_id)));
  const pts: MapPoint[] = data ? [
    ...data.warehouses.map((w: any) => ({ id: w.warehouse_id, lat: w.lat, lon: w.lon, kind: w.warehouse_id === "W1" ? "w1" : "w2", label: `${w.warehouse_id} ${w.name}` })),
    ...projects.map((p) => ({ id: p.project_id, lat: p.lat, lon: p.lon, kind: "project" as const, selected: sel === p.project_id,
      num: vehicles.some((v) => v.project_id === p.project_id) ? vehicles.findIndex((v) => v.project_id === p.project_id) + 1 : undefined,
      label: `${p.project_id} ${p.town} (${STATE_LABEL[p.state]})`, onClick: () => nav(`/pm/projects/${p.project_id}`) })),
    ...vehicles.map((v) => ({ id: v.vehicle_id, lat: v.lat, lon: v.lon, kind: "vehicle" as const, label: `${v.plate} → ${v.project_id}, ${v.phase}` })),
  ] : [];
  const lines = data && w1 ? vehicles.map((v) => {
    const p = projects.find((x) => x.project_id === v.project_id);
    return p ? { from: [w1.lat, w1.lon] as [number, number], to: [p.lat, p.lon] as [number, number], dashed: v.phase !== "on site" } : null;
  }).filter(Boolean) as any[] : [];

  return (
    <div className="max-w-[1600px] flex flex-col gap-5">
      <PageHeader title="Live map" context="Vehicles, sites and warehouses in real time." />
      {error && <ErrorState error={error} retry={reload} />}
      <StatStrip items={[
        { icon: <Navigation size={20} aria-hidden />, label: "On the road", value: data ? vehicles.filter((v) => v.phase !== "on site").length : "…" },
        { icon: <MapPinned size={20} aria-hidden />, label: "On site", value: data ? vehicles.filter((v) => v.phase === "on site").length : "…" },
        { icon: <Timer size={20} aria-hidden />, label: "Waiting at W1", value: data ? waiting.length : "…" },
        { icon: <Truck size={20} aria-hidden />, label: "Active projects on map", value: data ? projects.length : "…" },
      ]} />
      <section className="panel relative overflow-hidden p-2" aria-label="Map">
        <MapView points={pts.filter((p) => p.kind !== "project" || projects.find((x) => x.project_id === p.id && ["DISPATCH_APPROVED", "LOADED", "ON_SITE", "MERGED"].includes(x.state)))} lines={lines} height="calc(100dvh - 330px)" zoom={10} fit padLeft={370} />
        <div className="absolute z-10 top-5 left-16 bottom-5 w-[340px] max-w-[calc(100%-5rem)] flex flex-col gap-3 overflow-auto pointer-events-none">
          {vehicles.length === 0 && data && (
            <div className="pointer-events-auto rounded-xl bg-surface shadow-pop p-4 text-sm text-muted">No vehicle has left the warehouse yet.</div>)}
          {vehicles.map((v, i) => {
            const p = projects.find((x) => x.project_id === v.project_id);
            return (
              <button key={v.vehicle_id} onMouseEnter={() => setSel(v.project_id)} onFocus={() => setSel(v.project_id)} onMouseLeave={() => setSel(null)}
                onClick={() => nav(`/pm/projects/${v.project_id}`)}
                className={cx("pointer-events-auto text-left rounded-xl bg-surface shadow-pop p-4 cursor-pointer border-2", sel === v.project_id ? "border-brand" : "border-transparent")}>
                <div className="flex items-center gap-3">
                  <span className="w-6 h-6 rounded-full bg-ink text-white text-xs font-semibold grid place-items-center shrink-0">{i + 1}</span>
                  <span className="w-16 h-10 rounded-md bg-paper overflow-hidden grid place-items-center shrink-0"><VehicleImage id={v.vehicle_id} alt={v.plate} className="h-10 w-16" /></span>
                  <span className="min-w-0 flex-1"><span className="block mono font-medium whitespace-nowrap text-sm">{v.plate}</span><span className="block text-xs text-muted truncate">{p?.client_name}</span>
                    <span className="mt-1 inline-block"><Chip kind={v.phase === "on site" ? "ok" : "brand"}>{v.phase === "on site" ? "On site" : "On the road"}</Chip></span></span>
                </div>
                <div className="mt-3"><Track from="W1 Sfax" to={p ? `${v.project_id} ${p.town}` : v.project_id} pct={Math.round(v.progress * 100)} /></div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
