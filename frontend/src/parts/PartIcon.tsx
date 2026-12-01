// One consistent line-and-fill SVG per part category (48 × 48 grid, 1.5 px stroke, drawn here: no images).
// The three look-alike breakers differ by shape cues, not colour: DC shows the solid-and-dashed DC symbol
// and "+ −", AC shows the "~" wave; the rating (16, 20, 32 A) is printed large on the handle.
import PartImage from "./PartImage";
import { partInfo, PartKind } from "./partInfo";

const S = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };
const F = "var(--part-fill, color-mix(in srgb, currentColor 12%, transparent))";

function Breaker({ dc, amps }: { dc: boolean; amps?: number }) {
  return (
    <g>
      <rect x="12" y="6" width="24" height="36" rx="2.5" {...S} fill={F} />
      <path d="M24 6v-3M24 45v-3" {...S} />
      <rect x="17" y="12" width="14" height="10" rx="1.5" {...S} />
      <text x="24" y="20.5" textAnchor="middle" fontSize="8.5" fontWeight="600" fontFamily="IBM Plex Mono" fill="currentColor">{amps ?? "?"}</text>
      {dc ? (
        <g {...S}><path d="M17 30h14" /><path d="M17 34h3M22.5 34h3M28 34h3" /><text x="15" y="41" fontSize="6.5" fontFamily="IBM Plex Mono" fill="currentColor" stroke="none">+ −</text></g>
      ) : (
        <path d="M16 32c2.7-4 5.3-4 8 0s5.3 4 8 0" {...S} />
      )}
      <text x="40" y="12" fontSize="7" fontWeight="600" fontFamily="IBM Plex Mono" fill="currentColor">{dc ? "DC" : "AC"}</text>
    </g>
  );
}

function Coil({ end }: { end: "m" | "f" | "earth" }) {
  return (
    <g>
      <ellipse cx="20" cy="26" rx="12" ry="12" {...S} fill={F} />
      <ellipse cx="20" cy="26" rx="5" ry="5" {...S} />
      {end === "earth" && <path d="M10 20l20 12M11 30l18-10" {...S} strokeDasharray="2 2.5" />}
      <path d="M31 30c5 2 6 6 6 10" {...S} />
      {end === "m" && <g><rect x="33" y="38" width="8" height="6" rx="1" {...S} fill={F} /><path d="M41 41h5" {...S} /></g>}
      {end === "f" && <g><rect x="33" y="38" width="10" height="6" rx="1" {...S} fill={F} /><circle cx="40" cy="41" r="1.3" fill="currentColor" /></g>}
      {end === "earth" && <path d="M37 40v4M33 44h8M34.5 46h5M36 47.5h2" {...S} />}
    </g>
  );
}

const DRAW: Record<PartKind, (p: ReturnType<typeof partInfo>) => JSX.Element> = {
  panel: (p) => (
    <g>
      <path d="M8 34L14 10h28l-6 24z" {...S} fill={F} />
      <path d="M12.5 16h27.5M11 22h27.5M9.5 28h27.5M21 10l-6 24M30 10l-6 24" {...S} strokeWidth={1} />
      <path d="M22 34v8M16 42h12" {...S} />
      <text x="44" y="44" textAnchor="end" fontSize="7.5" fontWeight="600" fontFamily="IBM Plex Mono" fill="currentColor">{p.ratedW}</text>
    </g>
  ),
  inverter: (p) => (
    <g>
      <rect x="9" y="7" width="30" height="34" rx="3" {...S} fill={F} />
      <rect x="14" y="12" width="20" height="9" rx="1.5" {...S} />
      <path d="M16 31c2-4 4-4 6 0s4 4 6 0 4-4 6 0" {...S} />
      <path d="M16 45v-4M32 45v-4" {...S} />
      <text x="24" y="19.6" textAnchor="middle" fontSize="7.5" fontWeight="600" fontFamily="IBM Plex Mono" fill="currentColor">{p.ratedW ? (p.ratedW / 1000).toFixed(1) : "?"}</text>
      <text x="24" y="38.5" textAnchor="middle" fontSize="5.5" fontFamily="IBM Plex Mono" fill="currentColor">kW</text>
    </g>
  ),
  "breaker-dc": (p) => <Breaker dc amps={p.amps} />,
  "breaker-ac": (p) => <Breaker dc={false} amps={p.amps} />,
  "cable-m": () => <Coil end="m" />,
  "cable-f": () => <Coil end="f" />,
  "cable-earth": () => <Coil end="earth" />,
  rail: (p) => {
    const len = (p.lengthM ?? 1) >= 2 ? 36 : 18;
    return (
      <g>
        <path d={`M${24 - len / 2} 20h${len}v8h-${len}z`} {...S} fill={F} />
        <path d={`M${24 - len / 2} 24h${len}`} {...S} strokeWidth={1} />
        <text x="24" y="40" textAnchor="middle" fontSize="7.5" fontWeight="600" fontFamily="IBM Plex Mono" fill="currentColor">{p.lengthM} m</text>
      </g>
    );
  },
  clamp: () => (
    <g><path d="M12 30h24v6H12zM18 30v-10h12v10" {...S} fill={F} /><path d="M24 14v16" {...S} /><circle cx="24" cy="13" r="2.5" {...S} /></g>
  ),
  ballast: () => (
    <g><path d="M10 22l14-7 14 7v14l-14 7-14-7z" {...S} fill={F} /><path d="M10 22l14 7 14-7M24 29v14" {...S} />
      <text x="24" y="12" textAnchor="middle" fontSize="7" fontWeight="600" fontFamily="IBM Plex Mono" fill="currentColor">25kg</text></g>
  ),
  "box-breaker": () => (
    <g><rect x="8" y="10" width="32" height="28" rx="3" {...S} fill={F} /><path d="M12 22h24" {...S} />
      <rect x="14" y="16" width="5" height="12" rx="1" {...S} /><rect x="21.5" y="16" width="5" height="12" rx="1" {...S} /><rect x="29" y="16" width="5" height="12" rx="1" {...S} />
      <text x="24" y="46" textAnchor="middle" fontSize="6.5" fontFamily="IBM Plex Mono" fill="currentColor">IP65</text></g>
  ),
  "box-inverter": () => (
    <g><rect x="7" y="6" width="34" height="34" rx="3" {...S} fill={F} /><rect x="13" y="12" width="22" height="22" rx="2" {...S} />
      <path d="M17 26c2-3 3.5-3 5 0s3 3 5 0" {...S} /><text x="24" y="47" textAnchor="middle" fontSize="6.5" fontFamily="IBM Plex Mono" fill="currentColor">IP65</text></g>
  ),
  ties: () => (
    <g><path d="M14 36c-4-10 2-22 14-24" {...S} /><path d="M20 38c-4-10 2-22 14-24" {...S} /><path d="M26 40c-4-10 2-22 14-24" {...S} />
      <rect x="10" y="34" width="20" height="8" rx="2" {...S} fill={F} /></g>
  ),
  other: () => <g><rect x="10" y="10" width="28" height="28" rx="3" {...S} fill={F} /><path d="M17 24h14" {...S} /></g>,
};

export default function PartIcon({ sku, size = 32, className, title }: { sku: string; size?: number; className?: string; title?: string }) {
  const p = partInfo(sku);
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" className={className} role="img" aria-label={title ?? `${sku}, ${p.label}`}>
      {DRAW[p.kind](p)}
    </svg>
  );
}

/** Icon + mono SKU, the standard way to show a part anywhere in the app. */
export function PartTag({ sku, size = 32, sub }: { sku: string; size?: number; sub?: string }) {
  return (
    <span className="inline-flex items-center gap-2.5 min-w-0">
      <PartImage sku={sku} size={size + 8} />
      <span className="min-w-0"><span className="mono block leading-tight">{sku}</span>{sub && <span className="block text-xs text-muted truncate">{sub}</span>}</span>
    </span>
  );
}
