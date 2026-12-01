// Product photo when one exists in /public/parts (illustrative product photos, see DECISIONS.md),
// otherwise the drawn PartIcon. Only codes listed in PHOTOS are requested, so there are no 404s.
import { useState } from "react";
import PartIcon from "./PartIcon";

export const PHOTOS = new Set(["BAL-25", "BOX-BRK", "BOX-INV", "BRK-AC-20", "BRK-AC-32", "BRK-DC-16", "CAB-EARTH-6", "CAB-MC4-F",
  "CAB-MC4-M", "CLAMP-AL", "INV-3.6", "INV-5.0", "PV-450", "PV-550", "RAIL-1M", "RAIL-2M", "TIE-CAB", "INV-T6", "INV-T10", "BRK-AC4-16", "BRK-AC4-20"]);
export const FLEET_PHOTOS = new Set(["V01", "V02", "V03", "V04"]);

export default function PartImage({ sku, size = 56, className = "", label }: { sku: string; size?: number; className?: string; label?: string }) {
  const [broken, setBroken] = useState(false);
  const alt = label ?? `${sku} product photo`;
  return (
    <span className={`inline-grid place-items-center shrink-0 rounded-lg bg-white border border-line overflow-hidden ${className}`} style={{ width: size, height: size }}>
      {PHOTOS.has(sku) && !broken
        ? <img src={`/parts/${sku}.webp`} alt={alt} width={size} height={size} loading="lazy" onError={() => setBroken(true)} className="w-full h-full object-contain" />
        : <PartIcon sku={sku} size={Math.round(size * 0.78)} className="text-ink" title={alt} />}
    </span>
  );
}

export function VehicleImage({ id, className = "", alt }: { id: string; className?: string; alt: string }) {
  if (!FLEET_PHOTOS.has(id)) return null;
  return <img src={`/fleet/${id}.webp`} alt={alt} loading="lazy" className={`object-contain bg-white ${className}`} />;
}
