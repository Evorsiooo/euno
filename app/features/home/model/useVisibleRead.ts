import { useCallback, useEffect, useRef, useState } from "react";
import { takeEarlyRead } from "../../../entities/session/earlyRead";
import { requestLimit } from "../../../entities/session/requestLimit";

export type Read<T> = { readonly status: "loading" } | { readonly status: "error" } | { readonly status: "ready"; readonly value: T };

type Options<T> = {
  readonly path: string;
  readonly parse: (body: unknown) => T | null;
  /** How long to wait before asking again, or `null` to ask once. `quiet` counts the answers in a row that found nothing. */
  readonly waitMs: (value: T | null, quiet: number) => number | null;
  readonly isQuiet?: (value: T) => boolean;
  readonly timeoutSeconds: number;
  /** A change asks again at once. */
  readonly signal?: string;
};

/** The first ask of a visit may already be on its way. */
const fetchPublic = (path: string, signal: AbortSignal): Promise<Response> => takeEarlyRead(path, signal)?.response ?? fetch(path, { credentials: "omit", signal });

/**
 * One public read for a block of the Home. It asks only while the page is visible, one request at a time, keeps the last
 * good answer when a later ask fails, and stops when the block goes.
 */
export function useVisibleRead<T>(options: Options<T>): { readonly read: Read<T>; readonly retry: () => void } {
  const [read, setRead] = useState<Read<T>>({ status: "loading" });
  const [round, setRound] = useState(0);
  const latest = useRef(options);
  latest.current = options;
  const { path, signal } = options;

  useEffect(() => {
    const stopped = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    let quiet = 0;
    let last: T | null = null;
    const ask = async (): Promise<void> => {
      if (busy || stopped.signal.aborted) return;
      clearTimeout(timer);
      busy = true;
      const limit = requestLimit(stopped.signal, latest.current.timeoutSeconds);
      let value: T | null = null;
      try {
        const response = await fetchPublic(path, limit.signal);
        value = response.status === 200 ? latest.current.parse(await response.json()) : null;
      } catch {
        value = null;
      }
      limit.done();
      busy = false;
      if (stopped.signal.aborted) return;
      if (value === null) setRead((old) => (old.status === "ready" ? old : { status: "error" }));
      else {
        last = value;
        setRead({ status: "ready", value });
      }
      quiet = value === null || latest.current.isQuiet?.(value) === true ? Math.min(quiet + 1, 20) : 0;
      const wait = latest.current.waitMs(value, quiet);
      if (wait !== null && document.visibilityState !== "hidden") timer = setTimeout(() => void ask(), wait);
    };
    const onVisibility = (): void => {
      if (document.visibilityState === "hidden") return clearTimeout(timer);
      // Judged by the last good answer: a read that repeats only once it has something must repeat again after a return.
      if (latest.current.waitMs(last, 0) !== null) {
        quiet = 0;
        void ask();
      }
    };
    void ask();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [path, signal, round]);

  const retry = useCallback(() => {
    setRead({ status: "loading" });
    setRound((n) => n + 1);
  }, []);
  return { read, retry };
}
