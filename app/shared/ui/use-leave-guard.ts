import { useEffect, useRef } from "react";
import { entryIndex, pushEntry } from "./history-entry";

/** The same name as in `navigation/location.ts`, which sends it before changing screen. */
const LEAVE = "euno:leave";
const CHANGE = "euno:navigate";

// The guarding screen's handling of Back and Forward. The one listener below is added when this module loads, so it runs
// before the screens' own listeners: added later it would run after them, and they would already have left the screen.
let onBack: ((event: PopStateEvent) => void) | null = null;
if (typeof window !== "undefined") window.addEventListener("popstate", (event) => onBack?.(event), true);

/**
 * While `dirty`, leaving this screen (a menu link, Back or Forward) calls `ask` with the way to carry on, and closing
 * or reloading the tab shows the browser's own warning (unless `stillDirty` says the change is saved by now). While only
 * `running` (work that carries on as long as the screen is open), moves that stay on this screen pass.
 */
export function useLeaveGuard(dirty: boolean, ask: (leave: () => void) => void, stillDirty: () => boolean = () => true, running = false): void {
  const latest = useRef(ask);
  latest.current = ask;
  const now = useRef(stillDirty);
  now.current = stillDirty;
  useEffect(() => {
    if (!dirty && !running) return undefined;
    const stays = (target: string) => !dirty && new URL(target, window.location.origin).pathname === new URL(shown, window.location.origin).pathname;
    const address = () => window.location.pathname + window.location.search;
    // The query too: it names the open record on some screens.
    let shown = address();
    let shownAt = entryIndex();
    // The same screen can add entries of its own (an open record in the address).
    const moved = () => {
      shown = address();
      shownAt = entryIndex();
    };
    const stop = () => {
      window.removeEventListener(LEAVE, hold);
      window.removeEventListener(CHANGE, moved);
      if (onBack === back) onBack = null;
      window.removeEventListener("beforeunload", warn);
    };
    const hold = (event: Event) => {
      const carryOn = (event as CustomEvent<(() => void) & { to?: string }>).detail;
      // Another guard is already asking: one question is enough.
      if (event.defaultPrevented) return;
      // A move that stays here passes; `moved` notes where it went.
      if (carryOn.to !== undefined && stays(carryOn.to)) return;
      event.preventDefault();
      latest.current(() => {
        stop();
        carryOn();
      });
    };
    // The browser has already moved: go back to this screen's entry before the screens read the address, then ask.
    const back = (event: PopStateEvent) => {
      const target = address();
      if (target === shown) return;
      // Back within the screen: remember where it now is.
      if (stays(target)) {
        moved();
        return;
      }
      event.stopImmediatePropagation();
      const targetAt = entryIndex();
      if (shownAt !== null && targetAt !== null) {
        const steps = targetAt - shownAt;
        window.history.go(-steps);
        latest.current(() => {
          stop();
          window.history.go(steps);
        });
        return;
      }
      // An entry this app did not number: put the address back by adding an entry.
      pushEntry(shown);
      shownAt = entryIndex();
      latest.current(() => {
        stop();
        pushEntry(target);
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
    };
    const warn = (event: BeforeUnloadEvent) => {
      if (running || now.current()) event.preventDefault();
    };
    window.addEventListener(LEAVE, hold);
    window.addEventListener(CHANGE, moved);
    onBack = back;
    window.addEventListener("beforeunload", warn);
    return stop;
  }, [dirty, running]);
}
