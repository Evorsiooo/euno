import { useSyncExternalStore } from "react";

/**
 * The page address, as a store. One small piece of code instead of a router library: the address is the
 * only place the current screen is kept, so Back and shared links work (ux-spec section 1).
 */
const CHANGE = "euno:navigate";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("popstate", onChange);
  window.addEventListener(CHANGE, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(CHANGE, onChange);
  };
}

export function usePathname(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname, () => "/");
}

/** Moves to another screen without reloading the page, and adds one history entry. */
export function navigate(path: string): void {
  if (window.location.pathname === path) return;
  window.history.pushState(null, "", path);
  window.dispatchEvent(new Event(CHANGE));
  window.scrollTo(0, 0);
}
