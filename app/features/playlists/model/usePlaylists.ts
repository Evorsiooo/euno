import { useCallback, useEffect, useRef, useState } from "react";
import { listFromAnswer, outcomeOf, send, tracksFromAnswer, type Limits, type Outcome, type PlaylistRow, type TrackRow } from "./playlistsApi";

export type ListState =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly playlists: readonly PlaylistRow[]; readonly limits: Limits };

/** The playlists and the admin's limits. `reload` reads again and keeps what is on screen until the new answer arrives. */
export function usePlaylistList(): { readonly state: ListState; readonly reload: () => void } {
  const [state, setState] = useState<ListState>({ status: "loading" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    send("GET", "/api/admin/playlists", undefined, controller.signal)
      .then((reply) => {
        const list = reply !== null && reply.status === 200 ? listFromAnswer(reply.body) : null;
        setState((now) => (list !== null ? { status: "ready", ...list } : now.status === "ready" ? now : { status: "error" }));
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [round]);
  return { state, reload: useCallback(() => setRound((n) => n + 1), []) };
}

export type PagedState =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly tracks: readonly TrackRow[]; readonly next: string | null; readonly loadingMore: boolean; readonly moreFailed: boolean };

/**
 * A paged list of tracks: the tracks of one playlist, or a Library search. A new `path` cancels the earlier request, so a
 * slow answer for an old search can never replace the new one. `path` is the address without the continue marker.
 */
export function usePagedTracks(path: string | null): { readonly state: PagedState; readonly reload: () => void; readonly more: () => void } {
  const [state, setState] = useState<PagedState>({ status: "loading" });
  const [round, setRound] = useState(0);
  const running = useRef<AbortController | null>(null);
  const shown = useRef<string | null>(null);
  const latest = useRef(state);
  latest.current = state;

  useEffect(() => {
    if (path === null) return undefined;
    const controller = new AbortController();
    running.current?.abort();
    running.current = controller;
    if (shown.current !== path) setState({ status: "loading" });
    shown.current = path;
    send("GET", path, undefined, controller.signal)
      .then((reply) => {
        const page = reply !== null && reply.status === 200 ? tracksFromAnswer(reply.body) : null;
        setState((now) => (page !== null ? { status: "ready", ...page, loadingMore: false, moreFailed: false } : now.status === "ready" ? { ...now, loadingMore: false } : { status: "error" }));
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [path, round]);

  const more = useCallback(() => {
    const current = latest.current;
    if (path === null || current.status !== "ready" || current.next === null || current.loadingMore) return;
    const controller = new AbortController();
    running.current = controller;
    setState({ ...current, loadingMore: true, moreFailed: false });
    send("GET", `${path}${path.includes("?") ? "&" : "?"}after=${encodeURIComponent(current.next)}`, undefined, controller.signal)
      .then((reply) => {
        const page = reply !== null && reply.status === 200 ? tracksFromAnswer(reply.body) : null;
        setState((now) => {
          if (now.status !== "ready") return now;
          return page === null ? { ...now, loadingMore: false, moreFailed: true } : { status: "ready", tracks: [...now.tracks, ...page.tracks], next: page.next, loadingMore: false, moreFailed: false };
        });
      })
      .catch(() => undefined);
  }, [path]);

  return { state, reload: useCallback(() => setRound((n) => n + 1), []), more };
}

/** One change at a time: a second press while one runs does nothing, and leaving the screen cancels it. */
export function useChange(): { readonly pending: boolean; readonly run: (path: string, body: unknown) => Promise<{ readonly outcome: Outcome; readonly body: unknown } | null> } {
  const [pending, setPending] = useState(false);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const run = useCallback(async (path: string, body: unknown) => {
    if (running.current !== null) return null;
    const controller = new AbortController();
    running.current = controller;
    setPending(true);
    try {
      const reply = await send("POST", path, body, controller.signal);
      return { outcome: outcomeOf(reply), body: reply?.body };
    } catch {
      return null;
    } finally {
      if (running.current === controller) running.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }, []);
  return { pending, run };
}
