// FLIP animation: children with [data-flip] slide from their old position to the new one when the
// list changes (e.g. a card moves to another stage), and new cards fade in. Off for reduced motion.
import { useLayoutEffect, useRef } from "react";

export function useFlip<T extends HTMLElement>(dep: unknown) {
  const ref = useRef<T>(null);
  const prev = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, DOMRect>();
    el.querySelectorAll<HTMLElement>("[data-flip]").forEach((c) => {
      const id = c.dataset.flip!;
      const r = c.getBoundingClientRect();
      next.set(id, r);
      const old = prev.current.get(id);
      if (still || prev.current.size === 0) return;
      if (!old) c.animate([{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: "ease-out" });
      else if (Math.abs(old.left - r.left) > 1 || Math.abs(old.top - r.top) > 1)
        c.animate([{ transform: `translate(${old.left - r.left}px, ${old.top - r.top}px)` }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" });
    });
    prev.current = next;
  }, [dep]);
  return ref;
}
