import { useEffect, useRef, type RefObject } from "react";

/** How long the page is followed while what is above the part is still arriving. */
const SETTLE_MS = 4_000;
const TOUCHED = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/** Brings a part of the page into view, and keeps it there until the page settles or the visitor takes over. */
export function useScrollToPart(page: RefObject<HTMLElement | null>, part: string | null): void {
  const last = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const moved = last.current !== undefined && last.current !== part;
    last.current = part;
    const element = part === null ? null : document.getElementById(part);
    if (element === null || page.current === null) return;
    // Moving within the page to a part already on screen (a view or a show picked there): the page stays where it is.
    const { top, bottom } = element.getBoundingClientRect();
    if (moved && top < window.innerHeight / 2 && bottom > 0) return;
    const go = () => element.scrollIntoView({ block: "start" });
    go();
    const watch = new ResizeObserver(go);
    watch.observe(page.current);
    const stop = () => {
      watch.disconnect();
      window.clearTimeout(timer);
      for (const event of TOUCHED) window.removeEventListener(event, stop);
    };
    const timer = window.setTimeout(stop, SETTLE_MS);
    for (const event of TOUCHED) window.addEventListener(event, stop, { passive: true });
    return stop;
  }, [page, part]);
}
