import { useCallback, useEffect, useRef, useState } from "react";
import { changeReport, readReports, type ReportRow } from "./api";

export type ReportsState =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly rows: readonly ReportRow[]; readonly next: string | null };

/** The list behind one tab (new or done), and the two things that can be done with a row. */
export function useReports(done: boolean) {
  const [state, setState] = useState<ReportsState>({ status: "loading" });
  const [round, setRound] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const running = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    running.current = controller;
    setFailed(false);
    readReports(done, null, controller.signal)
      .then((page) => setState(page === null ? { status: "error" } : { status: "ready", ...page }))
      .catch(() => undefined);
    return () => controller.abort();
  }, [done, round]);

  const reload = useCallback(() => {
    setState({ status: "loading" });
    setRound((n) => n + 1);
  }, []);

  const more = (): void => {
    const controller = running.current;
    if (state.status !== "ready" || state.next === null || controller === null || busy) return;
    setBusy(true);
    setLoadingMore(true);
    readReports(done, state.next, controller.signal)
      .then((page) => {
        setFailed(page === null);
        if (page !== null) setState({ status: "ready", rows: [...state.rows, ...page.rows], next: page.next });
      })
      .catch(() => undefined)
      .finally(() => {
        setBusy(false);
        setLoadingMore(false);
      });
  };

  const change = (action: "done" | "mute", body: Parameters<typeof changeReport>[1]): void => {
    if (busy) return;
    setBusy(true);
    void changeReport(action, body)
      .then((ok) => {
        setFailed(!ok);
        if (ok) setRound((n) => n + 1);
      })
      .finally(() => setBusy(false));
  };

  return { state, failed, busy, loadingMore, reload, more, change };
}
