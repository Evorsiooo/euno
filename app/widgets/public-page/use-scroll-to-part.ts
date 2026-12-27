import { useEffect, type RefObject } from "react";

/** How long the page is followed while what is above the part is still arriving. */
const SETTLE_MS = 4_000;
const TOUCHED = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/** Brings a part of the page into view, and keeps it there until the page settles or the visitor takes over. */
export function useScrollToPart(page: RefObject<HTMLElement | null>, part: string | null): void {
  useEffect(() => {
    const element = part === null ? null : document.getElementById(part);
    if (element === null || page.current === null) return;
    // Already on screen (a view or a show was picked inside the part): the page stays where it is.
    const { top, bottom } = element.getBoundingClientRect();
    if (top < window.innerHeight / 2 && bottom > 0) return;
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
