import { useCallback, useEffect, useRef, useState } from "react";
import { listPath, outcomeOf, pageFromAnswer, send, type RoleFilter, type UserOutcome, type UserRow } from "./usersApi";

export type UserListState =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly users: readonly UserRow[]; readonly next: string | null; readonly loadingMore: boolean; readonly moreFailed: boolean };

/**
 * The table's data. Changing the filter cancels the earlier request, so a slow answer for the old filter can never replace
 * the new one. `reload` starts over from the first page; `more` adds the next page.
 */
export function useUserList(filter: RoleFilter): { readonly state: UserListState; readonly reload: () => void; readonly more: () => void } {
  const [state, setState] = useState<UserListState>({ status: "loading" });
  const [round, setRound] = useState(0);
  const running = useRef<AbortController | null>(null);
  const shownFilter = useRef<RoleFilter | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    running.current?.abort();
    running.current = controller;
    // A new filter starts from a skeleton. A reload after a change keeps the rows on screen until the new ones arrive,
    // so an open dialog for one of the rows does not vanish under the person.
    if (shownFilter.current !== filter) setState({ status: "loading" });
    shownFilter.current = filter;
    send("GET", listPath(filter, null), undefined, controller.signal)
      .then((reply) => {
        const page = reply !== null && reply.status === 200 ? pageFromAnswer(reply.body) : null;
        setState((now) => {
          if (page !== null) return { status: "ready", ...page, loadingMore: false, moreFailed: false };
          return now.status === "ready" ? { ...now, loadingMore: false } : { status: "error" };
        });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [filter, round]);

  const reload = useCallback(() => setRound((n) => n + 1), []);

  // The latest state, so `more` can decide outside a state updater (an updater may run twice in development).
  const latest = useRef(state);
  latest.current = state;

  const more = useCallback(() => {
    const current = latest.current;
    if (current.status !== "ready" || current.next === null || current.loadingMore) return;
    const controller = new AbortController();
    running.current = controller;
    setState({ ...current, loadingMore: true, moreFailed: false });
    send("GET", listPath(filter, current.next), undefined, controller.signal)
      .then((reply) => {
        const page = reply !== null && reply.status === 200 ? pageFromAnswer(reply.body) : null;
        setState((now) => {
          if (now.status !== "ready") return now;
          return page === null
            ? { ...now, loadingMore: false, moreFailed: true }
            : { status: "ready", users: [...now.users, ...page.users], next: page.next, loadingMore: false, moreFailed: false };
        });
      })
      .catch(() => undefined);
  }, [filter]);

  return { state, reload, more };
}

/** One admin action at a time: a second press while it runs does nothing, and closing the screen cancels it. */
export function useUserAction(): {
  readonly pending: boolean;
  readonly outcome: UserOutcome | null;
  readonly run: (method: "GET" | "POST", path: string, body: unknown) => Promise<UserOutcome | null>;
  readonly clear: () => void;
} {
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<UserOutcome | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const run = useCallback(async (method: "GET" | "POST", path: string, body: unknown): Promise<UserOutcome | null> => {
    if (running.current !== null) return null;
    const controller = new AbortController();
    running.current = controller;
    setPending(true);
    setOutcome(null);
    try {
      const result = outcomeOf(await send(method, path, body, controller.signal));
      running.current = null;
      setPending(false);
      setOutcome(result);
      return result;
    } catch {
      // Cancelled because the dialog closed: nothing to show.
      return null;
    }
  }, []);

  const clear = useCallback(() => setOutcome(null), []);
  return { pending, outcome, run, clear };
}
