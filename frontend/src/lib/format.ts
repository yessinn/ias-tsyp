// Formats from MASTER.md: "Tue 2 Dec", 24-hour time, space as thousands separator, units always.
// French when the interface is in French ("mar. 2 déc.", decimal comma).
import { getLang } from "./i18n";
import { nowMs } from "./clock";

const EN_D = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const EN_M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FR_D = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const FR_M = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const fr = () => getLang() === "fr";
const DAYS = new Proxy(EN_D, { get: (a, k) => (fr() ? FR_D : a)[k as any] });
const MONTHS = new Proxy(EN_M, { get: (a, k) => (fr() ? FR_M : a)[k as any] });

const toDate = (v: string | Date) => (typeof v === "string" ? new Date(v.length === 10 ? v + "T00:00:00" : v) : v);

export function day(v?: string | Date | null) {
  if (!v) return "—";
  const d = toDate(v);
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
export function dayYear(v?: string | Date | null) {
  if (!v) return "—";
  const d = toDate(v);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
export function time(v?: string | Date | null) {
  if (!v) return "—";
  const d = toDate(v);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
export function dayTime(v?: string | Date | null) {
  return v ? `${day(v)}, ${time(v)}` : "—";
}
export function num(n?: number | null, digits = 0) {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  const [i, f] = Math.abs(n).toFixed(digits).split(".");
  const s = i.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return (n < 0 ? "−" : "") + s + (f ? (fr() ? "," : ".") + f : "");
}
export const tnd = (n?: number | null) => `${num(n)} TND`;
export function ago(v?: string | Date | null) {
  if (!v) return "—";
  const s = (nowMs() - toDate(v).getTime()) / 1000;
  const f = fr();
  if (s < 60) return f ? "à l'instant" : "just now";
  if (s < 3600) return f ? `il y a ${Math.floor(s / 60)} min` : `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return f ? `il y a ${Math.floor(s / 3600)} h` : `${Math.floor(s / 3600)} h ago`;
  return f ? `il y a ${Math.floor(s / 86400)} j` : `${Math.floor(s / 86400)} d ago`;
}
export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const PAY_METHOD: Record<string, string> = { transfer: "Bank transfer", cheque: "Cheque", cash: "Cash", card: "Card", bank_loan: "Bank loan", prosol: "PROSOL (ANME)" };
/** Payment method as people say it. */
export const payMethod = (m: string) => PAY_METHOD[m] ?? m;
