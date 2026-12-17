import { useCallback, useEffect, useRef, useState } from "react";
import { listPath, outcomeOf, pageFromAnswer, send, type JingleFilter, type LibraryOutcome, type TrackRow } from "./libraryApi";

export type LibraryListState =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly tracks: readonly TrackRow[]; readonly next: string | null; readonly loadingMore: boolean; readonly moreFailed: boolean };

/**
 * The table's data. A new search or filter cancels the earlier request, so a slow answer for the old one can never replace
 * the new one. `reload` starts over from the first page and keeps the rows on screen until the new ones arrive; `more` adds the next page.
 */
export function useTrackList(search: string, jingle: JingleFilter): { readonly state: LibraryListState; readonly reload: () => void; readonly more: () => void } {
  const [state, setState] = useState<LibraryListState>({ status: "loading" });
  const [round, setRound] = useState(0);
  const running = useRef<AbortController | null>(null);
  const shownQuery = useRef<string | null>(null);
  const firstPage = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    running.current?.abort();
    running.current = controller;
    const key = `${search}\n${jingle}`;
    if (shownQuery.current !== key) setState({ status: "loading" });
    shownQuery.current = key;
    firstPage.current = true;
    send("GET", listPath(search, jingle, null), undefined, controller.signal)
      .then((reply) => {
        firstPage.current = false;
        const page = reply !== null && reply.status === 200 ? pageFromAnswer(reply.body) : null;
        setState((now) => {
          if (page !== null) return { status: "ready", ...page, loadingMore: false, moreFailed: false };
          return now.status === "ready" ? { ...now, loadingMore: false } : { status: "error" };
        });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [search, jingle, round]);

  const reload = useCallback(() => setRound((n) => n + 1), []);

  const latest = useRef(state);
  latest.current = state;

  const more = useCallback(() => {
    const current = latest.current;
    if (current.status !== "ready" || current.next === null || current.loadingMore || firstPage.current) return;
    const controller = new AbortController();
    running.current = controller;
    setState({ ...current, loadingMore: true, moreFailed: false });
    send("GET", listPath(search, jingle, current.next), undefined, controller.signal)
      .then((reply) => {
        const page = reply !== null && reply.status === 200 ? pageFromAnswer(reply.body) : null;
        setState((now) => {
          if (now.status !== "ready") return now;
          if (page === null) return { ...now, loadingMore: false, moreFailed: true };
          const seen = new Set(now.tracks.map((t) => t.id));
          return { status: "ready", tracks: [...now.tracks, ...page.tracks.filter((t) => !seen.has(t.id))], next: page.next, loadingMore: false, moreFailed: false };
        });
      })
      .catch(() => undefined);
  }, [search, jingle]);

  return { state, reload, more };
}

/** One change at a time: a second press while it runs does nothing, and leaving the screen cancels it. */
export function useLibraryAction(): {
  readonly pending: boolean;
  readonly outcome: LibraryOutcome | null;
  readonly run: (path: string, body: unknown) => Promise<LibraryOutcome | null>;
  readonly clear: () => void;
} {
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<LibraryOutcome | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const run = useCallback(async (path: string, body: unknown): Promise<LibraryOutcome | null> => {
    if (running.current !== null) return null;
    const controller = new AbortController();
    running.current = controller;
    setPending(true);
    setOutcome(null);
    try {
      const result = outcomeOf(await send("POST", path, body, controller.signal));
      running.current = null;
      setPending(false);
      setOutcome(result);
      return result;
    } catch {
      return null;
    }
  }, []);

  const clear = useCallback(() => setOutcome(null), []);
  return { pending, outcome, run, clear };
}
