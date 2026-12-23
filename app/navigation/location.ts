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

/** The query part of the address ("?show=…"), for a screen that shows one record. */
export function useSearch(): string {
  return useSyncExternalStore(subscribe, () => window.location.search, () => "");
}

/**
 * Sent before leaving a screen, with the way to carry on. A screen with unsaved typing cancels it and asks the person
 * (`shared/ui/use-leave-guard.ts`, which also handles Back).
 */
const LEAVE = "euno:leave";

/** Moves to another screen without reloading the page, and adds one history entry. */
export function navigate(path: string, options: NavigateOptions = {}): void {
  if (window.location.pathname + window.location.search === path) return;
  // The guard may let a move within the same screen pass, so it is told where the move goes.
  const go = Object.assign(() => move(path, options), { to: path });
  if (options.force === true || window.dispatchEvent(new CustomEvent(LEAVE, { cancelable: true, detail: go }))) go();
}

export type NavigateOptions = {
  /** Stay where the page is scrolled: for opening a record or a filter on the same screen. */
  readonly keepScroll?: boolean;
  /** Do not ask the screen first: for a move that follows a save. */
  readonly force?: boolean;
  /** Take this entry's place, so Back does not return to a screen that only sends the person on again. */
  readonly replace?: boolean;
};

/** Entries are numbered so an unsaved screen can undo a Back exactly (the other half is `shared/ui/history-entry.ts`). */
function move(path: string, options: NavigateOptions): void {
  const at: unknown = (window.history.state as { eunoAt?: unknown } | null)?.eunoAt;
  const here = typeof at === "number" ? at : 0;
  if (options.replace === true) window.history.replaceState({ eunoAt: here }, "", path);
  else window.history.pushState({ eunoAt: here + 1 }, "", path);
  window.dispatchEvent(new Event(CHANGE));
  if (options.keepScroll !== true) window.scrollTo(0, 0);
}
