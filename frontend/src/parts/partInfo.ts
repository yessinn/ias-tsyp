// What a SKU is, derived from the SKU itself (same rule as the backend's rated_w from the item name).
// No invented data: unknown SKUs fall back to "other".
export type PartKind =
  | "panel" | "inverter" | "breaker-dc" | "breaker-ac" | "cable-m" | "cable-f" | "cable-earth"
  | "rail" | "clamp" | "ballast" | "box-breaker" | "box-inverter" | "ties" | "other";

export interface PartInfo { kind: PartKind; ratedW?: number; amps?: number; lengthM?: number; label: string }

export function partInfo(sku: string): PartInfo {
  const n = (re: RegExp) => { const m = sku.match(re); return m ? parseFloat(m[1]) : undefined; };
  if (sku.startsWith("PV-")) { const w = n(/PV-(\d+)/); return { kind: "panel", ratedW: w, label: w ? `${w} W` : "panel" }; }
  if (sku.startsWith("INV-")) { const kw = n(/INV-([\d.]+)/); return { kind: "inverter", ratedW: kw ? kw * 1000 : undefined, label: kw ? `${kw} kW` : "inverter" }; }
  if (sku.startsWith("BRK-DC")) { const a = n(/-(\d+)$/); return { kind: "breaker-dc", amps: a, label: `DC ${a ?? ""} A` }; }
  if (sku.startsWith("BRK-AC")) { const a = n(/-(\d+)$/); return { kind: "breaker-ac", amps: a, label: `AC ${a ?? ""} A` }; }
  if (sku === "CAB-MC4-M") return { kind: "cable-m", label: "MC4 male" };
  if (sku === "CAB-MC4-F") return { kind: "cable-f", label: "MC4 female" };
  if (sku.startsWith("CAB-EARTH")) return { kind: "cable-earth", label: "earth 6 mm²" };
  if (sku.startsWith("RAIL-")) { const m = n(/RAIL-(\d+)M/); return { kind: "rail", lengthM: m, label: `rail ${m ?? ""} m` }; }
  if (sku.startsWith("CLAMP")) return { kind: "clamp", label: "clamp" };
  if (sku.startsWith("BAL-")) return { kind: "ballast", label: "ballast 25 kg" };
  if (sku === "BOX-BRK") return { kind: "box-breaker", label: "breaker box" };
  if (sku === "BOX-INV") return { kind: "box-inverter", label: "inverter box" };
  if (sku.startsWith("TIE-")) return { kind: "ties", label: "cable ties" };
  return { kind: "other", label: sku };
}
