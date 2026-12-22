import { useCallback, useEffect, useState } from "react";

const MARK = "nowPlaying";
const onTop = (): boolean => typeof window.history.state === "object" && window.history.state !== null && MARK in window.history.state;

/** Whether Now playing is open. It adds one history entry, so the browser's Back closes it and stays on the screen. */
export function useNowPlayingHistory(): readonly [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onPop = (): void => setOpen(onTop());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const change = useCallback((next: boolean) => {
    if (next && !onTop()) window.history.pushState({ [MARK]: true }, "");
    setOpen(next);
    // Closing by the button takes the entry out again. The mark goes first, so a second click cannot step back twice.
    if (!next && onTop()) {
      window.history.replaceState(null, "");
      window.history.back();
    }
  }, []);
  return [open, change];
}
