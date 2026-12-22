import type { DeckTimers } from "./deckHost";

/**
 * One request with the station's time limit. `limit` ends the wait when the time is up or the session closes (which
 * aborts everything in `aborts`), even if the read ignores its cancel signal. `done` must be called when it is over.
 */
export function limitedRequest(
  timers: DeckTimers,
  aborts: Set<AbortController>,
  seconds: number | undefined,
): { readonly controller: AbortController; readonly limit: <T>(read: Promise<T>) => Promise<T>; readonly done: () => void } {
  const controller = new AbortController();
  aborts.add(controller);
  const timer = seconds === undefined ? undefined : timers.setTimeout(() => controller.abort(), seconds * 1_000);
  const cancelled = new Promise<never>((_, reject) => controller.signal.addEventListener("abort", () => reject(new Error("cancelled"))));
  cancelled.catch(() => undefined);
  return {
    controller,
    limit: (read) => Promise.race([read, cancelled]),
    done: () => {
      if (timer !== undefined) timers.clearTimeout(timer);
      aborts.delete(controller);
    },
  };
}
