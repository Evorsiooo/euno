/** One reading of the server's clock and the monotonic times around it. */
export type ClockReading = { readonly utc: number; readonly sentAtMono: number; readonly receivedAtMono: number };

export type ClockSyncOptions = {
  readonly samples: number;
  /** An answer this quick is good enough to stop waiting for a better one. */
  readonly maxRttMs: number;
  readonly read: () => Promise<number>;
  readonly monoNow: () => number;
  /** Whether this sync is still the newest one. */
  readonly current: () => boolean;
  /** Every answered read, in order. Which one counts is the caller's choice. */
  readonly use: (reading: ClockReading) => void;
  /** All reads are over. */
  readonly finished?: () => void;
};

/**
 * Reads the server's clock several times. Resolves as soon as there is an answer quick enough to go by, else when
 * the reads are over (`false` when every one failed); the rest of the reads carry on behind it.
 */
export function syncServerClock(o: ClockSyncOptions): Promise<boolean> {
  return new Promise((resolve) => {
    let answered = false;
    const run = async (): Promise<void> => {
      for (let i = 0; i < Math.max(1, o.samples) && o.current(); i += 1) {
        const sentAtMono = o.monoNow();
        const utc = await o.read().catch(() => Number.NaN);
        const receivedAtMono = o.monoNow();
        if (!Number.isFinite(utc) || !o.current()) continue;
        answered = true;
        o.use({ utc, sentAtMono, receivedAtMono });
        if (receivedAtMono - sentAtMono <= o.maxRttMs) resolve(true);
      }
      o.finished?.();
      resolve(answered);
    };
    void run();
  });
}
