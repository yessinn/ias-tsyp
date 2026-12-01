// Technical drawing of a real solar kit, built only from the kit lines given (from the API).
// Roof with exactly N panels -> DC link -> inverter -> AC link -> breaker box (DC + AC breaker),
// accessories as counted stacks. M1 failures are drawn on the part they concern.
import { ReactNode } from "react";
import PartIcon from "./PartIcon";
import { partInfo } from "./partInfo";

export interface KitCheck { code: string; ok: boolean; message: string; rule?: string }
const STD_AC = [10, 16, 20, 25, 32, 40, 50, 63];
const RED = "var(--blocked)", INK = "var(--ink)", MUTED = "var(--muted)", OK = "var(--ok)";

function Part({ sku, x, y, size, color, dashed, children }: { sku: string; x: number; y: number; size: number; color: string; dashed?: boolean; children?: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y})`} style={{ color }}>
      {dashed ? <rect width={size} height={size} rx="6" fill="none" stroke={color} strokeWidth="1.5" strokeDasharray="5 4" /> : <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden><PartIcon sku={sku} size={48} /></svg>}
      {children}
    </g>
  );
}

export default function KitDiagram({ lines, template, checks }: {
  lines: Record<string, number>; template?: Record<string, number>; checks?: KitCheck[]; compact?: boolean;
}) {
  const failed = (code: string) => checks?.some((c) => c.code === code && !c.ok) ?? false;
  const qty = (sku: string) => lines[sku] ?? 0;
  const skus = Object.keys({ ...template, ...lines });
  const panelSku = skus.find((s) => partInfo(s).kind === "panel" && qty(s) > 0) ?? skus.find((s) => partInfo(s).kind === "panel");
  const invSku = skus.find((s) => partInfo(s).kind === "inverter" && qty(s) > 0) ?? skus.find((s) => partInfo(s).kind === "inverter");
  const dcSku = skus.find((s) => partInfo(s).kind === "breaker-dc");
  const acSkus = skus.filter((s) => partInfo(s).kind === "breaker-ac" && qty(s) > 0);
  const acSku = acSkus[0] ?? skus.find((s) => partInfo(s).kind === "breaker-ac");
  const nPanels = panelSku ? qty(panelSku) : 0;
  const panelW = (panelSku && partInfo(panelSku).ratedW) || 0;
  const invW = (invSku && qty(invSku) ? partInfo(invSku).ratedW : 0) || 0;
  const ratio = invW ? (nPanels * panelW) / invW : null;
  const needA = invW ? STD_AC.find((a) => a >= (1.25 * invW) / 230) : undefined;
  const dcFail = failed("dc_ac");
  const acFail = failed("ac_breaker");
  const isMissing = (s?: string) => !!s && !!template && (template[s] ?? 0) > 0 && qty(s) === 0;

  const accessories = skus.filter((s) => !["panel", "inverter", "breaker-dc", "breaker-ac"].includes(partInfo(s).kind));
  const per = 6, rowH = 62;
  const accRows = Math.max(1, Math.ceil(accessories.length / per));
  const W = 780, accTop = 236, H = accTop + accRows * rowH;
  // Roof: panels in two rows, exactly nPanels
  const cols = Math.max(1, Math.ceil(nPanels / 2));
  const pw = Math.min(34, 250 / Math.max(cols, 4)), ph = 44, gap = 4;
  const roofX = 24, roofY = 28;
  const roofW = Math.max(cols * (pw + gap) + 36, 170);

  const summary = [
    `${nPanels} × ${panelSku ?? "panel"}${panelW ? ` (${((nPanels * panelW) / 1000).toFixed(2)} kW)` : ""}`,
    invSku && qty(invSku) ? `inverter ${invSku}` : "no inverter",
    ratio !== null ? `DC/AC ratio ${ratio.toFixed(2)}${dcFail ? " (fails)" : ""}` : "",
    acSku && qty(acSku) ? `AC breaker ${acSku}${acFail ? ` (needs ${needA} A)` : ""}` : "AC breaker missing",
    ...skus.filter(isMissing).map((s) => `${s} missing`),
  ].filter(Boolean).join("; ");

  return (
    <figure className="w-full">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`Kit diagram: ${summary}`}>
        {/* roof */}
        <path d={`M${roofX} ${roofY + 2 * ph + 30} L${roofX + 18} ${roofY - 6} H${roofX + roofW} L${roofX + roofW - 18} ${roofY + 2 * ph + 30} Z`}
          fill="var(--paper)" stroke={MUTED} strokeWidth="1.2" />
        {Array.from({ length: nPanels }).map((_, i) => {
          const r = i < cols ? 0 : 1, c = i < cols ? i : i - cols;
          const x = roofX + 22 + c * (pw + gap) + (r === 0 ? 6 : 0), y = roofY + 4 + r * (ph + 6);
          return (
            <g key={i} transform={`translate(${x} ${y})`}>
              <rect width={pw} height={ph} rx="2" fill={dcFail ? "var(--blocked-bg)" : "var(--w1-tint)"} stroke={dcFail ? RED : "var(--w1)"} strokeWidth="1.3" />
              <path d={`M0 ${ph / 3}H${pw}M0 ${(2 * ph) / 3}H${pw}M${pw / 2} 0V${ph}`} stroke={dcFail ? RED : "var(--w1)"} strokeWidth=".6" opacity=".7" />
            </g>
          );
        })}
        {nPanels === 0 && <text x={roofX + roofW / 2} y={roofY + ph} textAnchor="middle" fontSize="13" fill={RED}>no panels</text>}
        <text x={roofX + 8} y={roofY + 2 * ph + 48} fontSize="14" fontFamily="IBM Plex Mono" fill={dcFail ? RED : INK} fontWeight="500">
          {nPanels} × {panelSku ?? "—"} = {((nPanels * panelW) / 1000).toFixed(2)} kW</text>

        {/* DC link */}
        {(() => {
          const x1 = roofX + roofW - 6, x2 = 432, y = roofY + ph + 8;
          return (
            <g>
              <path d={`M${x1} ${y}H${x2}`} stroke={dcFail ? RED : MUTED} strokeWidth={dcFail ? 2.5 : 1.5} strokeDasharray={dcFail ? "0" : "6 4"} />
              <rect x={(x1 + x2) / 2 - 58} y={y - 30} width="116" height="22" rx="4" fill={dcFail ? RED : "var(--surface)"} stroke={dcFail ? RED : "var(--line)"} />
              <text x={(x1 + x2) / 2} y={y - 15} textAnchor="middle" fontSize="13" fontFamily="IBM Plex Mono" fontWeight="600" fill={dcFail ? "#fff" : INK}>
                {ratio === null ? "DC/AC —" : dcFail ? `${ratio.toFixed(2)} ${ratio > 1.3 ? "> 1.3" : "< 0.9"}` : `DC/AC ${ratio.toFixed(2)}`}</text>
              <text x={(x1 + x2) / 2} y={y + 18} textAnchor="middle" fontSize="11" fill={MUTED}>DC</text>
            </g>
          );
        })()}

        {/* inverter */}
        <Part sku={invSku ?? "INV-?"} x={432} y={roofY + 14} size={84} color={dcFail ? RED : INK} dashed={!invSku || qty(invSku) === 0}>
          <text x="42" y="104" textAnchor="middle" fontSize="13" fontFamily="IBM Plex Mono" fill={dcFail ? RED : INK}>{invSku && qty(invSku) ? invSku : "inverter missing"}</text>
        </Part>

        {/* AC link + breaker box */}
        <path d={`M520 ${roofY + ph + 8}H560`} stroke={acFail ? RED : MUTED} strokeWidth="1.5" strokeDasharray="6 4" />
        <text x="540" y={roofY + ph + 26} textAnchor="middle" fontSize="11" fill={MUTED}>AC</text>
        <rect x="560" y={roofY - 2} width="196" height="122" rx="8" fill="var(--surface)" stroke="var(--line-strong)" />
        <text x="572" y={roofY + 14} fontSize="11" fill={MUTED}>breaker box</text>
        <Part sku={dcSku ?? "BRK-DC-?"} x={574} y={roofY + 22} size={70} color={failed("dc_breaker") ? RED : INK} dashed={!dcSku || qty(dcSku) === 0}>
          <text x="35" y="86" textAnchor="middle" fontSize="12" fontFamily="IBM Plex Mono" fill={failed("dc_breaker") ? RED : INK}>{dcSku && qty(dcSku) ? dcSku : "DC missing"}</text>
        </Part>
        <Part sku={acSku ?? "BRK-AC-?"} x={668} y={roofY + 22} size={70} color={acFail ? RED : INK} dashed={!acSku || qty(acSku) === 0}>
          <text x="35" y="86" textAnchor="middle" fontSize="12" fontFamily="IBM Plex Mono" fill={acFail ? RED : INK}>{acSku && qty(acSku) ? acSku : "AC missing"}</text>
        </Part>
        {acFail && needA && <text x="703" y={roofY + 136} textAnchor="middle" fontSize="12" fontWeight="600" fill={RED}>needs {needA} A</text>}

        {/* accessories as counted stacks */}
        {accessories.map((s, i) => {
          const x = 24 + (i % per) * 126, y = accTop + Math.floor(i / per) * rowH;
          const miss = isMissing(s);
          const extra = !!template && !(s in template) && qty(s) > 0;
          const diff = !!template && !miss && !extra && template[s] !== undefined && template[s] !== qty(s);
          const color = miss || extra ? RED : diff ? "var(--risk)" : INK;
          return (
            <Part key={s} sku={s} x={x} y={y} size={46} color={color} dashed={miss}>
              <text x="52" y="20" fontSize="17" fontFamily="IBM Plex Mono" fontWeight="600" fill={color}>{miss ? "0" : `×${qty(s)}`}</text>
              <text x="52" y="38" fontSize="11" fontFamily="IBM Plex Mono" fill={miss || extra ? RED : MUTED}>{miss ? "missing" : extra ? "extra" : diff ? `of ${template![s]}` : partInfo(s).label}</text>
            </Part>
          );
        })}
        {checks && checks.every((c) => c.ok) && <text x={24} y={accTop - 14} fontSize="12" fill={OK}>✓ kit matches the template</text>}
      </svg>
      <figcaption className="sr-only">{summary}</figcaption>
    </figure>
  );
}
