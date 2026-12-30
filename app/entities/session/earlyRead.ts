/**
 * Public reads that `index.html` starts while the app is still downloading, so a first visit does not wait for the
 * code and then for the data. The first reader of an address takes its answer, however long it is still on the way.
 */
type Early = { readonly answers: Record<string, Promise<Response> | undefined>; readonly arrived: Record<string, number | undefined> };

/** What is on air moves on, so an answer that has been lying about for longer than this is asked again. */
const MAX_AGE_MS = 15_000;

const early = (): Early | undefined => (globalThis as { eunoEarlyReads?: Early }).eunoEarlyReads;

/** How long the answer for `path` has been waiting for a reader. 0 while it is still on the way. */
export function earlyAgeMs(path: string): number {
  const at = early()?.arrived[path];
  return at === undefined ? 0 : performance.now() - at;
}

/** The read already started for `path`, once. The wait ends when `signal` does. */
export function takeEarlyRead(path: string, signal: AbortSignal, maxAgeMs = MAX_AGE_MS): Promise<Response> | undefined {
  const answers = early()?.answers;
  const read = answers?.[path];
  if (answers === undefined || read === undefined) return undefined;
  delete answers[path];
  if (earlyAgeMs(path) > maxAgeMs) return undefined;
  return Promise.race([read, new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new Error("timed out")), { once: true }))]);
}
