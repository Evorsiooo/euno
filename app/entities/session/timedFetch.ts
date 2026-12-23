import { currentStation } from "../station/station";

/**
 * `fetch` with the station's time limit, so no screen waits for ever. The limit covers reading the body too.
 * The caller's own signal still cancels. `seconds` replaces the station's limit (uploads take longer).
 * A request that runs out of time rejects while the caller's signal is not aborted, so it reads as a failure.
 */
export function timedFetch(input: string, init: RequestInit = {}, seconds: number = currentStation().requestTimeoutSeconds): Promise<Response> {
  const controller = new AbortController();
  const parent = init.signal ?? undefined;
  const stop = (): void => controller.abort();
  if (parent?.aborted === true) stop();
  else parent?.addEventListener("abort", stop);
  setTimeout(() => {
    stop();
    parent?.removeEventListener("abort", stop);
  }, seconds * 1_000);
  return fetch(input, { ...init, signal: controller.signal });
}
