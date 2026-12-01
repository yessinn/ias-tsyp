// Leaflet map that works OFFLINE: no tiles by default, a muted lat/lon grid with town labels instead.
// Set VITE_TILE_URL (e.g. a local tile server or cached tiles) to show a base map.
import L from "leaflet";
import { useEffect, useRef, useState } from "react";

export interface MapPoint { id: string; lat: number; lon: number; kind: "project" | "w1" | "w2" | "vehicle" | "lead" | "done";
  label: string; title?: string; selected?: boolean; onClick?: () => void; num?: number | string }
export interface MapLine { from: [number, number]; to: [number, number]; dashed?: boolean }

const TOWNS: [string, number, number][] = [
  ["Sfax", 34.7406, 10.7603], ["Sakiet Ezzit", 34.80, 10.76], ["Sakiet Eddaier", 34.795, 10.80], ["Gremda", 34.79, 10.72],
  ["Chihia", 34.805, 10.69], ["Thyna", 34.68, 10.70], ["Agareb", 34.7333, 10.5333], ["Jebeniana", 35.0333, 10.9167],
  ["Mahres", 34.5222, 10.4958], ["Skhira", 34.3006, 10.0719], ["Kerkennah", 34.7167, 11.1833], ["El Jem", 35.2964, 10.7068],
  ["Mahdia", 35.5047, 11.0622], ["Sousse", 35.8256, 10.6084], ["Gabes", 33.8815, 10.0982],
];

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();

function icon(p: MapPoint): L.DivIcon {
  const color = { project: css("ink"), w1: css("w1"), w2: css("w2"), vehicle: css("brand"), lead: css("muted"), done: css("line-strong") }[p.kind];
  if (p.num !== undefined) {
    const sz = 26;
    const ring = p.selected ? `box-shadow:0 0 0 3px #fff,0 0 0 5px ${css("brand")};` : "box-shadow:0 0 0 3px #fff,0 2px 6px rgba(0,0,0,.25);";
    return L.divIcon({ className: "", iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2],
      html: `<div role="img" aria-label="${p.title ?? p.label}" style="width:${sz}px;height:${sz}px;border-radius:50%;background:${color};${ring}color:#fff;display:grid;place-items:center;font:600 12px Rubik,sans-serif">${p.num}</div>` });
  }
  const size = p.kind === "w1" || p.kind === "w2" ? 16 : p.kind === "vehicle" ? 18 : p.kind === "lead" || p.kind === "done" ? 8 : 12;
  const ring = p.selected ? `box-shadow:0 0 0 3px ${css("surface")},0 0 0 5px ${color};` : `box-shadow:0 0 0 2px ${css("surface")};`;
  const shape = p.kind === "w1" || p.kind === "w2" ? "border-radius:3px;" : "border-radius:50%;";
  const inner = p.kind === "vehicle"
    ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z"/></svg>` : "";
  return L.divIcon({ className: "", iconSize: [size, size], iconAnchor: [size / 2, size / 2],
    html: `<div role="img" aria-label="${p.title ?? p.label}" style="width:${size}px;height:${size}px;background:${color};${shape}${ring}display:grid;place-items:center">${inner}</div>` });
}

export interface MapCircle { lat: number; lon: number; km: number; tone?: "brand" | "ok" | "risk" }
export default function MapView({ points, lines = [], circles = [], height = 360, center = [34.75, 10.75], zoom = 10, fit, onPick, padLeft = 0 }: {
  points: MapPoint[]; lines?: MapLine[]; circles?: MapCircle[]; height?: number | string; center?: [number, number]; zoom?: number; fit?: boolean;
  onPick?: (lat: number, lon: number) => void; padLeft?: number;
}) {
  const fitted = useRef(false);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const lineLayer = useRef<L.LayerGroup | null>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const [online, setOnline] = useState<boolean | null>(null);

  useEffect(() => {
    const m = L.map(el.current!, { zoomControl: true, attributionControl: true, scrollWheelZoom: false }).setView(center, zoom);
    (el.current as any).__map = m; // lets browser tests place a pin at given coordinates
    m.attributionControl.setPrefix(false);
    // Offline grid first; real OSM streets on top when online. If no tile arrives within 5 s, the
    // street layer is removed and the grid stays (offline at the jury).
    let timer = 0;
    const g = L.layerGroup().addTo(m);
    const tiles = (import.meta.env.VITE_TILE_URL as string | undefined) ?? "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
    if (tiles !== "off") {
      const t = L.tileLayer(tiles, { maxZoom: 18, className: "gpc-tiles",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' });
      let ok = false;
      t.on("tileload", () => { if (!ok) { ok = true; m.removeLayer(g); setOnline(true); } });
      t.addTo(m);
      timer = window.setTimeout(() => { if (!ok && map.current === m) { m.removeLayer(t); setOnline(false); } }, 6000);
    }
    {
      for (let lat = 33.5; lat <= 37.5; lat += 0.25)
        L.polyline([[lat, 9.5], [lat, 11.8]], { color: css("line"), weight: lat % 1 === 0 ? 1.2 : 0.6, interactive: false }).addTo(g);
      for (let lon = 9.5; lon <= 11.8; lon += 0.25)
        L.polyline([[33.5, lon], [37.5, lon]], { color: css("line"), weight: lon % 1 === 0 ? 1.2 : 0.6, interactive: false }).addTo(g);
      TOWNS.forEach(([n, la, lo]) => L.marker([la, lo], { interactive: false, keyboard: false,
        icon: L.divIcon({ className: "", iconSize: [120, 14], iconAnchor: [-6, 7],
          html: `<span style="font:500 12px Rubik,sans-serif;color:${css("muted")};white-space:nowrap">${n}</span>` }) }).addTo(g));
    }
    layer.current = L.layerGroup().addTo(m);
    m.on("click", (e: L.LeafletMouseEvent) => pickRef.current?.(+e.latlng.lat.toFixed(5), +e.latlng.lng.toFixed(5)));
    if (pickRef.current) m.getContainer().style.cursor = "crosshair";
    map.current = m;
    return () => { window.clearTimeout(timer); m.remove(); map.current = null; lineLayer.current = null; markers.current.clear(); };
  }, []);

  useEffect(() => {
    const g = layer.current;
    if (!g || !map.current) return;
    // Lines are redrawn; markers are kept by id so a moving vehicle glides to its new position.
    lineLayer.current?.clearLayers();
    if (!lineLayer.current) lineLayer.current = L.layerGroup().addTo(map.current);
    lines.forEach((ln) => L.polyline([ln.from, ln.to], { color: css("ink"), weight: 1.5, opacity: 0.6, dashArray: ln.dashed ? "4 4" : undefined }).addTo(lineLayer.current!));
    circles.forEach((c) => L.circle([c.lat, c.lon], { radius: c.km * 1000, color: css(c.tone === "ok" ? "ok" : c.tone === "risk" ? "risk" : "brand"),
      weight: 1.5, opacity: 0.7, fillOpacity: 0.06, dashArray: "6 6", interactive: false }).addTo(lineLayer.current!));
    const seen = new Set<string>();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    points.forEach((p) => {
      seen.add(p.id);
      const old = markers.current.get(p.id);
      if (old) {
        old.setIcon(icon(p));
        old.setTooltipContent(p.label);
        const from = old.getLatLng(), to = L.latLng(p.lat, p.lon);
        if (!from.equals(to)) {
          if (still) old.setLatLng(to);
          else {
            const t0 = performance.now(), dur = 1200;
            const stepFn = (now: number) => {
              const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
              old.setLatLng([from.lat + (to.lat - from.lat) * e, from.lng + (to.lng - from.lng) * e]);
              if (k < 1) requestAnimationFrame(stepFn);
            };
            requestAnimationFrame(stepFn);
          }
        }
        return;
      }
      const mk = L.marker([p.lat, p.lon], { icon: icon(p), title: p.title ?? p.label, keyboard: !!p.onClick, zIndexOffset: p.kind === "vehicle" ? 1000 : 0 })
        .bindTooltip(p.label, { direction: "top", offset: [0, -8] });
      if (p.onClick) mk.on("click", p.onClick);
      mk.addTo(g);
      markers.current.set(p.id, mk);
    });
    for (const [id, mk] of markers.current) if (!seen.has(id)) { g.removeLayer(mk); markers.current.delete(id); }
    if (fit && points.length > 1 && !fitted.current) {
      fitted.current = true;  // frame the data once; afterwards the user's own zoom and pan are kept
      map.current.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lon])), { paddingTopLeft: [padLeft + 30, 30], paddingBottomRight: [30, 30], maxZoom: 13 });
    }
  }, [JSON.stringify(points.map((p) => [p.id, p.lat, p.lon, p.selected])), JSON.stringify(lines), JSON.stringify(circles)]);

  return (
    <div className="relative isolate z-0">
      <div ref={el} style={{ height }} className="rounded-lg overflow-hidden" aria-label="Map of projects, warehouses and vehicles" role="region" />
      {online === false && <span className="absolute top-2 right-2 z-[500] text-xs bg-surface/95 rounded px-2 py-1 text-muted shadow-card">Offline map: no street tiles</span>}
    </div>
  );
}
