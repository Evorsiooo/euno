interface Times {
  /** How long a successful answer is reused, in seconds. */
  readonly cacheSeconds: number;
  /** How long a failure is remembered before trying again, in seconds. */
  readonly failureCacheSeconds: number;
}

/**
 * An outside answer, asked for at most once per period. The answer (a failure is `null`) is kept in memory for the
 * times given, under `key`, and requests that arrive together share one outbound call.
 */
export function remembered<T>(now: () => number) {
  let kept: { readonly key: string; readonly until: number; readonly value: T | null } | null = null;
  let running: { readonly key: string; readonly promise: Promise<T | null> } | null = null;

  return async (key: string, times: Times, ask: () => Promise<T | null>): Promise<T | null> => {
    if (kept !== null && kept.key === key && kept.until > now()) return kept.value;
    if (running !== null && running.key === key) return running.promise;
    const promise = ask().catch(() => null);
    running = { key, promise };
    const value = await promise;
    const seconds = value === null ? times.failureCacheSeconds : times.cacheSeconds;
    kept = { key, until: now() + seconds * 1000, value };
    if (running?.promise === promise) running = null;
    return value;
  };
}
