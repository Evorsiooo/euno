import { useCallback, useEffect, useRef, useState } from "react";
import { pageFromAnswer, historyPath, type HistoryFilter, type Play } from "./history";
import { sessionFetch } from "../../../entities/session/sessionFetch";

export type HistoryState =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly rows: readonly Play[]; readonly next: number | null; readonly loadingMore: boolean; readonly moreFailed: boolean };

async function fetchPage(path: string, signal: AbortSignal) {
  try {
    const response = await sessionFetch(path, { credentials: "same-origin", signal });
    return response.status === 200 ? pageFromAnswer(await response.json().catch(() => null)) : null;
  } catch (error) {
    if (signal.aborted) throw error;
    return null;
  }
}

/** The list. A new filter cancels the earlier request, so a slow old answer can never replace the new one. */
export function useHistory(filter: HistoryFilter): { readonly state: HistoryState; readonly reload: () => void; readonly more: () => void } {
  const [state, setState] = useState<HistoryState>({ status: "loading" });
  const [round, setRound] = useState(0);
  const running = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    running.current?.abort();
    running.current = controller;
    setState({ status: "loading" });
    fetchPage(historyPath(filter, null), controller.signal)
      .then((page) => setState(page === null ? { status: "error" } : { status: "ready", ...page, loadingMore: false, moreFailed: false }))
      .catch(() => undefined);
    return () => controller.abort();
  }, [filter, round]);

  const latest = useRef(state);
  latest.current = state;

  const more = useCallback(() => {
    const current = latest.current;
    if (current.status !== "ready" || current.next === null || current.loadingMore) return;
    const controller = new AbortController();
    running.current = controller;
    setState({ ...current, loadingMore: true, moreFailed: false });
    fetchPage(historyPath(filter, current.next), controller.signal)
      .then((page) =>
        setState((now) => {
          if (now.status !== "ready") return now;
          return page === null
            ? { ...now, loadingMore: false, moreFailed: true }
            : { status: "ready", rows: [...now.rows, ...page.rows], next: page.next, loadingMore: false, moreFailed: false };
        }),
      )
      .catch(() => undefined);
  }, [filter]);

  return { state, reload: useCallback(() => setRound((n) => n + 1), []), more };
}
