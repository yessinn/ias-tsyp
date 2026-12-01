// Server-Sent Events: one connection per signed-in user. Components subscribe to message kinds.
import { createContext, ReactNode, useContext, useEffect, useRef, useState } from "react";
import { getToken } from "./api";

type Msg = { kind: string; [k: string]: any };
type Listener = (m: Msg) => void;
interface Ctx { connected: boolean; on: (kind: string, fn: Listener) => () => void }
const LiveCtx = createContext<Ctx>({ connected: false, on: () => () => {} });

export function LiveProvider({ children, enabled }: { children: ReactNode; enabled: boolean }) {
  const [connected, setConnected] = useState(false);
  const listeners = useRef(new Map<string, Set<Listener>>());
  useEffect(() => {
    if (!enabled) return;
    const es = new EventSource(`/api/stream?token=${encodeURIComponent(getToken() ?? "")}`);
    es.addEventListener("hello", () => setConnected(true));
    es.onerror = () => setConnected(false);
    es.onmessage = (e) => {
      const m: Msg = JSON.parse(e.data);
      listeners.current.get(m.kind)?.forEach((fn) => fn(m));
      listeners.current.get("*")?.forEach((fn) => fn(m));
    };
    return () => es.close();
  }, [enabled]);
  const on = (kind: string, fn: Listener) => {
    if (!listeners.current.has(kind)) listeners.current.set(kind, new Set());
    listeners.current.get(kind)!.add(fn);
    return () => listeners.current.get(kind)!.delete(fn);
  };
  return <LiveCtx.Provider value={{ connected, on }}>{children}</LiveCtx.Provider>;
}
export const useLive = () => useContext(LiveCtx);

/** Re-run `fn` whenever one of these message kinds arrives. */
export function useLiveRefresh(kinds: string[], fn: () => void) {
  const { on } = useLive();
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const offs = kinds.map((k) => on(k, () => ref.current()));
    return () => offs.forEach((o) => o());
  }, [kinds.join(",")]);
}
