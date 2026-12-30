/**
 * Public reads that `index.html` starts while the app is still downloading, so a first visit does not wait for the
 * code and then for the data. The first reader of an address takes its answer, however long it is still on the way.
 */
type Early = { readonly answers: Record<string, Promise<Response> | undefined>; readonly arrived: Record<string, number | undefined> };

/** What is on air moves on, so an answer that has been lying about for longer than this is asked again. */
const MAX_AGE_MS = 15_000;

const early = (): Early | undefined => (globalThis as { eunoEarlyReads?: Early }).eunoEarlyReads;

export type EarlyRead = {
  readonly response: Promise<Response>;
  /** How long the answer had been waiting for a reader; 0 when it was still on the way. */
  readonly waitedMs: number;
};

/** The read already started for `path`, once. The wait ends when `signal` does. */
export function takeEarlyRead(path: string, signal: AbortSignal, maxAgeMs = MAX_AGE_MS): EarlyRead | undefined {
  const page = early();
  const read = page?.answers[path];
  if (page === undefined || read === undefined) return undefined;
  delete page.answers[path];
  const at = page.arrived[path];
  const waitedMs = at === undefined ? 0 : performance.now() - at;
  if (waitedMs > maxAgeMs) return undefined;
  const timedOut = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new Error("timed out")), { once: true }));
  return { response: Promise.race([read, timedOut]), waitedMs };
}
