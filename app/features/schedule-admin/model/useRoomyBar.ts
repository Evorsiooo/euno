import { useSyncExternalStore } from "react";

/** From this width the calendar's tools fit on the page bar beside the title; below it they get their own line. */
const ROOMY = "(min-width: 64rem)";

function subscribe(changed: () => void): () => void {
  const query = window.matchMedia(ROOMY);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}

export const useRoomyBar = (): boolean => useSyncExternalStore(subscribe, () => window.matchMedia(ROOMY).matches);
