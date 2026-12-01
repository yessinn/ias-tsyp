// French catalogue. Keys are the English texts as shown on screen; {1}, {2}… stand for any value
// (numbers, IDs, dates, names). Split by area; later parts win on duplicates.
import { CORE } from "./fr_core";
import { HR } from "./fr_hr";
import { MORE } from "./fr_more";
import { OPS } from "./fr_ops";
import { PM } from "./fr_pm";
import { PORTAL } from "./fr_portal";
import { SERVER } from "./fr_server";

export const FR: Record<string, string> = { ...SERVER, ...CORE, ...PM, ...OPS, ...PORTAL, ...HR, ...MORE };

/** Special cases that a key cannot express. */
export const FR_PATTERNS: [RegExp, string | ((m: RegExpMatchArray, t: (s: string) => string) => string)][] = [
  // map list: "1. A00137 Gremda (Loaded)"
  [/^(.*) \((On site|Loaded|Merged|Dispatch approved|Accepted|New|Date proposed|Stock requested|Partly picked|Installed|In after-sales)\)$/, (m, t) => `${m[1]} (${t(m[2])})`],
  // crew lists: "Hichem Karray (driver), Khaled Ayadi"
  [/^(.*)\(driver\)(.*)$/, (m) => `${m[1]}(chauffeur)${m[2]}`],
  // vehicle line: "Vehicle V01 TUN 123 (D-Max), crew: …, trip T1"
  [/^Vehicle (.+), crew: (.+), trip (.+)$/, (m) => `Véhicule ${m[1]}, équipe : ${m[2].replace("(driver)", "(chauffeur)")}, tournée ${m[3]}`],
];
