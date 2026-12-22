import { useCallback, useEffect, useRef, useState } from "react";
import { listPath, outcomeOf, pageFromAnswer, send, type JingleFilter, type LibraryOutcome, type TrackRow } from "./libraryApi";

type Page = NonNullable<ReturnType<typeof pageFromAnswer>>;

export type LibraryListState =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | (Page & {
      readonly status: "ready";
      readonly loadingMore: boolean;
      readonly moreFailed: boolean;
      /** A newer read of the same list is on its way. */
      readonly refreshing: boolean;
      /** The last refresh failed, so the rows may be out of date. */
      readonly stale: boolean;
    });

const shownState = (page: Page): LibraryListState => ({ status: "ready", ...page, loadingMore: false, moreFailed: false, refreshing: false, stale: false });

async function readPage(path: string, signal: AbortSignal): Promise<Page | null> {
  const reply = await send("GET", path, undefined, signal);
  return reply !== null && reply.status === 200 ? pageFromAnswer(reply.body) : null;
}

/** Joins the next page on, leaving out rows already there. */
function joined(before: Page, after: Page): Page {
  const seen = new Set(before.tracks.map((t) => t.id));
  return { ...after, tracks: [...before.tracks, ...after.tracks.filter((t) => !seen.has(t.id))] };
}

/** Reads from the first page until at least `want` rows are in, so a refresh keeps the pages that were open. */
export async function readUpTo(read: (after: string | null) => Promise<Page | null>, want: number): Promise<Page | null> {
  let page = await read(null);
  while (page !== null && page.next !== null && page.tracks.length < want) {
    const more = await read(page.next);
    page = more === null ? null : joined(page, more);
  }
  return page;
}

/**
 * The table's data. A new search or filter cancels the earlier request, so a slow answer for the old one can never replace
 * the new one. `reload` reads the shown pages again and keeps the rows on screen meanwhile; `more` adds the next page.
 */
export function useTrackList(search: string, jingle: JingleFilter): { readonly state: LibraryListState; readonly reload: () => void; readonly more: () => void } {
  const [state, setState] = useState<LibraryListState>({ status: "loading" });
  const [round, setRound] = useState(0);
  const running = useRef<AbortController | null>(null);
  const shownQuery = useRef<string | null>(null);
  const latest = useRef(state);
  latest.current = state;

  useEffect(() => {
    const controller = new AbortController();
    running.current?.abort();
    running.current = controller;
    const key = `${search}\n${jingle}`;
    const same = shownQuery.current === key;
    shownQuery.current = key;
    const now = latest.current;
    const want = same && now.status === "ready" ? now.tracks.length : 0;
    setState((before) => (same && before.status === "ready" ? { ...before, loadingMore: false, refreshing: true } : { status: "loading" }));
    readUpTo((after) => readPage(listPath(search, jingle, after), controller.signal), want)
      .then((page) => {
        setState((before) => {
          if (page !== null) return shownState(page);
          return before.status === "ready" ? { ...before, refreshing: false, stale: true } : { status: "error" };
        });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [search, jingle, round]);

  const reload = useCallback(() => setRound((n) => n + 1), []);

  const more = useCallback(() => {
    const current = latest.current;
    if (current.status !== "ready" || current.next === null || current.loadingMore || current.refreshing) return;
    const controller = new AbortController();
    running.current = controller;
    setState({ ...current, loadingMore: true, moreFailed: false });
    readPage(listPath(search, jingle, current.next), controller.signal)
      .then((page) => {
        setState((before) => {
          if (before.status !== "ready") return before;
          if (page === null) return { ...before, loadingMore: false, moreFailed: true };
          return { ...before, ...joined(before, page), loadingMore: false, moreFailed: false };
        });
      })
      .catch(() => undefined);
  }, [search, jingle]);

  return { state, reload, more };
}

/**
 * The open track: the row in the list, or, for an address that names a track the list does not show, one read for it.
 * Keeps the last known row, so a new search does not close the track being edited.
 */
export function useOpenTrack(id: string | null, shown: readonly TrackRow[]): { readonly track: TrackRow | null; readonly forget: () => void } {
  const [kept, setKept] = useState<TrackRow | null>(null);
  const found = id === null ? undefined : shown.find((t) => t.id === id);
  useEffect(() => {
    if (found !== undefined) setKept(found);
  }, [found]);
  const missing = id !== null && found === undefined && kept?.id !== id;
  useEffect(() => {
    if (!missing) return undefined;
    const controller = new AbortController();
    readPage(`/api/admin/library?id=${encodeURIComponent(id ?? "")}`, controller.signal)
      .then((page) => setKept(page?.tracks[0] ?? null))
      .catch(() => undefined);
    return () => controller.abort();
  }, [id, missing]);
  // A deleted track is not brought back by going Back to its address.
  const forget = () => setKept(null);
  if (id === null) return { track: null, forget };
  return { track: found ?? (kept?.id === id ? kept : null), forget };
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
