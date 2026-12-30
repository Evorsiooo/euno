/**
 * Public reads that `index.html` starts while the app is still downloading, so a first visit does not wait for the
 * code and then for the data. The first reader of an address takes its answer. An old one is left alone.
 */
type Early = { readonly at: number; readonly answers: Record<string, Promise<Response> | undefined> };

const MAX_AGE_MS = 5_000;

/** The answer already on its way for `path`, once. The wait ends when `signal` does. */
export function takeEarlyRead(path: string, signal: AbortSignal): Promise<Response> | undefined {
  const early = (globalThis as { eunoEarlyReads?: Early }).eunoEarlyReads;
  const read = early?.answers[path];
  if (early === undefined || read === undefined) return undefined;
  delete early.answers[path];
  if (performance.now() - early.at > MAX_AGE_MS) return undefined;
  return Promise.race([read, new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new Error("timed out")), { once: true }))]);
}
