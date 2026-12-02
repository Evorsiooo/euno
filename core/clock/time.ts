/**
 * Branded time types. Three different clocks all look like a `number`, so the
 * compiler cannot stop a caller from mixing them. These brands do:
 *
 * - `MonoMs`: monotonic client time (`performance.now()` style). Timers,
 *   watchdogs and drift only. Never comparable to wall-clock time.
 * - `UtcMs`: server-offset UTC epoch time. Schedule and sync math only.
 * - `MediaMs`: a position inside a media file.
 *
 * Values are validated once, where they enter `core/` (the `monoMs`, `utcMs`
 * and `mediaMs` constructors). Code inside `core/` then trusts them.
 */
declare const clockBrand: unique symbol;

/** Monotonic client time in integer ms. */
export type MonoMs = number & { readonly [clockBrand]: "mono" };
/** Server-offset UTC epoch time in integer ms. */
export type UtcMs = number & { readonly [clockBrand]: "utc" };
/** Position inside a media file in integer ms (`>= 0`). */
export type MediaMs = number & { readonly [clockBrand]: "media" };

function assertFinite(value: number, label: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number`);
  }
  return Math.round(value);
}

/** Validates and brands a monotonic timestamp. Fractions are rounded. */
export function monoMs(value: number): MonoMs {
  return assertFinite(value, "monotonic time") as MonoMs;
}

/** Validates and brands a UTC epoch timestamp. Fractions are rounded. */
export function utcMs(value: number): UtcMs {
  return assertFinite(value, "UTC time") as UtcMs;
}

/** Validates and brands a media position. Must be `>= 0`. */
export function mediaMs(value: number): MediaMs {
  const rounded = assertFinite(value, "media position");
  if (rounded < 0) {
    throw new RangeError("media position must be non-negative");
  }
  return rounded as MediaMs;
}

/** `time + deltaMs` on the monotonic clock. */
export function monoPlus(time: MonoMs, deltaMs: number): MonoMs {
  return (time + deltaMs) as MonoMs;
}

/** `time + deltaMs` on the UTC clock. */
export function utcPlus(time: UtcMs, deltaMs: number): UtcMs {
  return (time + deltaMs) as UtcMs;
}

/** `time + deltaMs` as a media position, never below `0`. */
export function mediaPlus(time: MediaMs, deltaMs: number): MediaMs {
  return Math.max(0, time + deltaMs) as MediaMs;
}

/** Latest of two monotonic times. */
export function laterMono(a: MonoMs, b: MonoMs): MonoMs {
  return a >= b ? a : b;
}

/** Earliest of the given monotonic times, or `null` when none. */
export function earliestMono(times: readonly (MonoMs | null)[]): MonoMs | null {
  let best: MonoMs | null = null;
  for (const time of times) {
    if (time !== null && (best === null || time < best)) {
      best = time;
    }
  }
  return best;
}

/**
 * Pairs one server UTC reading with the monotonic time it was taken at, so UTC
 * can be projected forward on the monotonic clock without trusting wall time.
 */
export interface ClockAnchor {
  readonly utc: UtcMs;
  readonly atMono: MonoMs;
}

/** Estimated server UTC at monotonic time `now`. */
export function utcAt(anchor: ClockAnchor, now: MonoMs): UtcMs {
  return (anchor.utc + (now - anchor.atMono)) as UtcMs;
}

/** Monotonic time at which server UTC `utc` is reached. */
export function monoAtUtc(anchor: ClockAnchor, utc: UtcMs): MonoMs {
  return (anchor.atMono + (utc - anchor.utc)) as MonoMs;
}
