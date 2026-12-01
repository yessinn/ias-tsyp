// Two languages, English (source) and French. Every text node and label on screen goes through one catalogue
// (src/i18n/fr.ts), including messages that come from the server. Numbers, IDs and dates inside a text are
// kept: "19 active accounts" is looked up as "{1} active accounts" and rebuilt as "19 comptes actifs".
// Elements marked data-i18n="off" (names, emails, codes, user input) are never translated.
import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { FR, FR_PATTERNS } from "../i18n/fr";

export type Lang = "en" | "fr";
const KEY = "gpc.lang";

function initial(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "en" || v === "fr") return v;
  } catch { /* storage blocked */ }
  return (navigator.language || "").toLowerCase().startsWith("fr") ? "fr" : "en";
}
let current: Lang = initial();
export const getLang = () => current;

// ---------------------------------------------------------------- string translation
const DAY = { Mon: "lun.", Tue: "mar.", Wed: "mer.", Thu: "jeu.", Fri: "ven.", Sat: "sam.", Sun: "dim." } as Record<string, string>;
const MON = { Jan: "janv.", Feb: "févr.", Mar: "mars", Apr: "avr.", May: "mai", Jun: "juin", Jul: "juil.", Aug: "août",
  Sep: "sept.", Oct: "oct.", Nov: "nov.", Dec: "déc." } as Record<string, string>;
// A token is any word holding a digit (12, 10.5, A00141, PV-450, 09:30, R0003) or a short day / month name.
const TOKEN = /[A-Za-zÀ-ÿ]*\d(?:[\w/+%×-]|[.,:](?=\w))*|\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b(?=[\s,.]|$)/g;
const tokenFr = (t: string) => DAY[t] ?? MON[t] ?? t.replace(/^(\d+)\.(\d+)$/, "$1,$2");

// Every catalogue key with {1}, {2}… also works as a template: {n} matches any text (names, codes, dates).
const TEMPLATES: [RegExp, string, number[]][] = Object.keys(FR).filter((k) => /\{\d+\}/.test(k))
  .sort((a, b) => b.replace(/\{\d+\}/g, "").length - a.replace(/\{\d+\}/g, "").length)
  .map((k) => {
    const order: number[] = [];
    const src = k.split(/(\{\d+\})/).map((p) => {
      const m = p.match(/^\{(\d+)\}$/);
      if (m) { order.push(+m[1]); return "(.+?)"; }
      return p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }).join("");
    return [new RegExp(`^${src}$`), FR[k], order];
  });
const WORDS = new RegExp(`\\b(${[...Object.keys(DAY), ...Object.keys(MON)].join("|")})\\b`, "g");
const value = (v: string) => FR[v] ?? v.replace(WORDS, (w) => DAY[w] ?? MON[w] ?? w).replace(/^(\d+)\.(\d+)$/, "$1,$2");

const cache = new Map<string, string | null>();
export const misses = new Set<string>();

function lookup(s: string): string | null {
  if (s in FR) return FR[s];
  // numbers / ids / dates as placeholders
  const toks: string[] = [];
  const key = s.replace(TOKEN, (m) => { toks.push(m); return `{${toks.length}}`; });
  if (toks.length && key in FR) return FR[key].replace(/\{(\d+)\}/g, (_, i) => tokenFr(toks[+i - 1] ?? ""));
  for (const [re, fr, order] of TEMPLATES) {
    const m = s.match(re);
    if (m) {
      const vals: Record<number, string> = {};
      order.forEach((n, i) => { vals[n] = value(m[i + 1]); });
      return fr.replace(/\{(\d+)\}/g, (_, n) => vals[+n] ?? "");
    }
  }
  for (const [re, fn] of FR_PATTERNS) {
    const m = s.match(re);
    if (m) return typeof fn === "string" ? s.replace(re, fn) : fn(m, translate);
  }
  // long texts: translate sentence by sentence
  const parts = s.split(/(?<=[.!?])\s+(?=[A-Z0-9])/);
  if (parts.length > 1) {
    const tr = parts.map((p) => lookup(p));
    if (tr.every((x) => x !== null)) return tr.join(" ");
  }
  return null;
}

/** Translate one English text to the current language (identity in English). */
export function translate(text: string): string {
  if (current === "en" || !text) return text;
  const m = text.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
  const core = m[2];
  if (core.includes("@")) return text;
  if (!/[A-Za-z]{2}/.test(core)) return text.replace(/(\d) d\b/g, "$1 j"); // "18 d" -> "18 j"
  // only numbers, codes and dates: just put day and month names in French ("14 Sep" -> "14 sept.")
  if (!/[A-Za-z]{2}/.test(core.replace(TOKEN, "").replace(/\b(lun|mar|mer|jeu|ven|sam|dim|janv|févr|mars|avr|mai|juin|juil|août|sept|oct|nov|déc)\b\.?/g, "")))
    return text.replace(WORDS, (w) => DAY[w] ?? MON[w] ?? w);
  let out = cache.get(core);
  if (out === undefined) {
    out = lookup(core);
    cache.set(core, out);
    if (out === null && import.meta.env.DEV) misses.add(core);
  }
  return out === null ? text : m[1] + out + m[3];
}
if (import.meta.env.DEV) (window as any).__i18n = { misses, translate };

/** For code that builds strings (document title, confirm dialogs). */
export const t = translate;

// ---------------------------------------------------------------- live DOM translation
const ATTRS = ["placeholder", "title", "aria-label", "alt"];
const origText = new WeakMap<Text, string>();
const lastText = new WeakMap<Text, string>();
const origAttr = new WeakMap<Element, Record<string, string>>();
const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "CODE", "NOSCRIPT"]);

function skipped(el: Element | null): boolean {
  for (let e = el; e; e = e.parentElement) {
    if (SKIP.has(e.tagName)) return true;
    if (e.getAttribute("data-i18n") === "off") return true;
  }
  return false;
}
function doText(n: Text) {
  const v = n.nodeValue ?? "";
  if (lastText.get(n) !== v) origText.set(n, v); // new text from the app
  const src = origText.get(n) ?? v;
  const out = skipped(n.parentElement) ? src : translate(src);
  lastText.set(n, out);
  if (out !== v) n.nodeValue = out;
}
function doAttrs(el: Element) {
  if (skipped(el)) return;
  let o = origAttr.get(el);
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (v === null) continue;
    if (!o) { o = {}; origAttr.set(el, o); }
    const last = (el as any)[`__i18n_${a}`];
    if (last !== v) o[a] = v;
    const out = translate(o[a]);
    (el as any)[`__i18n_${a}`] = out;
    if (out !== v) el.setAttribute(a, out);
  }
}
function walk(root: Node) {
  if (root.nodeType === 3) return doText(root as Text);
  if (root.nodeType !== 1) return;
  doAttrs(root as Element);
  const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = it.nextNode(); n; n = it.nextNode()) n.nodeType === 3 ? doText(n as Text) : doAttrs(n as Element);
}
let observer: MutationObserver | null = null;
function start() {
  if (observer) return;
  observer = new MutationObserver((list) => {
    for (const r of list) {
      if (r.type === "characterData") doText(r.target as Text);
      else if (r.type === "attributes") doAttrs(r.target as Element);
      else r.addedNodes.forEach(walk);
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  walk(document.body);
}

// ---------------------------------------------------------------- React side
const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: current, setLang: () => {} });

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setL] = useState<Lang>(current);
  const setLang = (l: Lang) => {
    current = l;
    cache.clear();
    try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
    setL(l);
  };
  useEffect(() => {
    document.documentElement.lang = lang;
    start();
    walk(document.body); // re-translate everything already on screen
  }, [lang]);
  // key: formatted dates and numbers are rebuilt in the new language
  return <Ctx.Provider value={{ lang, setLang }}><div key={lang} className="contents">{children}</div></Ctx.Provider>;
}
export const useLang = () => useContext(Ctx);

/** EN | FR switch. */
export function LangSwitch({ className = "" }: { className?: string }) {
  const { lang, setLang } = useLang();
  return (
    <div role="group" aria-label="Language" data-i18n="off" className={`inline-flex rounded-lg border border-line-strong overflow-hidden text-sm font-medium ${className}`}>
      {(["fr", "en"] as Lang[]).map((l) => (
        <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}
          className={`h-9 px-3 cursor-pointer ${lang === l ? "bg-ink text-white" : "bg-surface hover:bg-paper"}`}>{l.toUpperCase()}</button>
      ))}
    </div>
  );
}
