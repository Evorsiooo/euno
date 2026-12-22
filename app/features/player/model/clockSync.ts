/** One reading of the server's clock, placed at the middle of its round trip. */
export type ClockReading = { readonly utc: number; readonly atMono: number; readonly rttMs: number };

export type ClockSyncOptions = {
  readonly samples: number;
  /** An answer slower than this is kept only while there is nothing quicker. */
  readonly maxRttMs: number;
  readonly read: () => Promise<number>;
  readonly monoNow: () => number;
  /** Whether this sync is still the newest one. */
  readonly current: () => boolean;
  /** A reading better than every one before it in this sync. */
  readonly use: (reading: ClockReading) => void;
};

/**
 * Reads the server's clock several times and keeps the quickest answer, which is the least wrong one. Resolves as
 * soon as there is something to go by (`false` when every read failed); the rest of the reads carry on behind it.
 */
export function syncServerClock(o: ClockSyncOptions): Promise<boolean> {
  return new Promise((resolve) => {
    let best: ClockReading | null = null;
    const run = async (): Promise<void> => {
      for (let i = 0; i < Math.max(1, o.samples) && o.current(); i += 1) {
        const sentAt = o.monoNow();
        const utc = await o.read().catch(() => Number.NaN);
        const receivedAt = o.monoNow();
        if (!Number.isFinite(utc) || !o.current()) continue;
        const reading = { utc, atMono: (sentAt + receivedAt) / 2, rttMs: receivedAt - sentAt };
        if (best !== null && reading.rttMs >= best.rttMs) continue;
        best = reading;
        o.use(reading);
        if (reading.rttMs <= o.maxRttMs) resolve(true);
      }
      resolve(best !== null);
    };
    void run();
  });
}
