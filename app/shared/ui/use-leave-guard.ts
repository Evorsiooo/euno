import { useEffect, useRef } from "react";

/** The same name as in `navigation/location.ts`, which sends it before changing screen. */
const LEAVE = "euno:leave";

// The guarding screen's handling of Back and Forward. The one listener below is added when this module loads, so it runs
// before the screens' own listeners: added later it would run after them, and they would already have left the screen.
let onBack: ((event: PopStateEvent) => void) | null = null;
if (typeof window !== "undefined") window.addEventListener("popstate", (event) => onBack?.(event), true);

/**
 * While `dirty`, leaving this screen (a menu link, Back or Forward) calls `ask` with the way to carry on, and closing
 * or reloading the tab shows the browser's own warning. While only `running` (work that carries on as long as the screen
 * is open), moves that stay on this screen pass.
 */
export function useLeaveGuard(dirty: boolean, ask: (leave: () => void) => void, running = false): void {
  const latest = useRef(ask);
  latest.current = ask;
  useEffect(() => {
    if (!dirty && !running) return undefined;
    const stays = (target: string) => !dirty && new URL(target, window.location.origin).pathname === new URL(shown, window.location.origin).pathname;
    const address = () => window.location.pathname + window.location.search;
    // The query too: it names the open record on some screens.
    let shown = address();
    const stop = () => {
      window.removeEventListener(LEAVE, hold);
      if (onBack === back) onBack = null;
      window.removeEventListener("beforeunload", warn);
    };
    const hold = (event: Event) => {
      const carryOn = (event as CustomEvent<(() => void) & { to?: string }>).detail;
      if (carryOn.to !== undefined && stays(carryOn.to)) {
        shown = carryOn.to;
        return;
      }
      event.preventDefault();
      latest.current(() => {
        stop();
        carryOn();
      });
    };
    // The browser has already moved: put the address back before the screens read it, then ask.
    const back = (event: PopStateEvent) => {
      const target = address();
      if (target === shown) return;
      // Back within the screen: remember where it now is.
      if (stays(target)) {
        shown = target;
        return;
      }
      event.stopImmediatePropagation();
      window.history.pushState(null, "", shown);
      latest.current(() => {
        stop();
        window.history.pushState(null, "", target);
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
    };
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener(LEAVE, hold);
    onBack = back;
    window.addEventListener("beforeunload", warn);
    return stop;
  }, [dirty, running]);
}
