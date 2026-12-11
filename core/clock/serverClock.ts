/**
 * Pure clock-offset and integer-millisecond timeline helpers.
 *
 * Separates the three clock roles required by the architecture:
 * 1. Server-offset time (shared schedule and sync math, UTC epoch ms)
 * 2. Monotonic elapsed time (RTT measurement and watchdogs, integer ms)
 * 3. Local display time (handled strictly at the UI presentation layer)
 */

/** Raw ping sample recorded against a monotonic clock. */
export interface ClockPingSample {
  /** Monotonic client timestamp when the request started (integer ms). */
  readonly clientSendMonoMs: number;
  /** Monotonic client timestamp when the response arrived (integer ms). */
  readonly clientReceiveMonoMs: number;
  /** Authoritative server UTC timestamp in the response payload (integer ms). */
  readonly serverTimeUtcMs: number;
}

/** Synchronized offset snapshot anchored to the monotonic clock. */
export interface ClockSyncSnapshot {
  /** Offset added to `clientMonoMs` to estimate `serverTimeUtcMs`. */
  readonly offsetMs: number;
  /** Round-trip time of the selected/filtered sample in integer ms. */
  readonly rttMs: number;
  /** Monotonic timestamp when this snapshot was anchored (integer ms). */
  readonly anchoredAtMonoMs: number;
}

/**
 * Truncates a finite number toward zero to an exact safe integer, rejecting
 * NaN and infinities so floating-point drift never leaks into timeline math.
 */
export function toSafeIntegerMs(value: number, label = "timestamp"): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number`);
  }
  const truncated = Math.trunc(value);
  if (!Number.isSafeInteger(truncated)) {
    throw new RangeError(`${label} must be within safe integer bounds`);
  }
  return truncated === 0 ? 0 : truncated;
}

/**
 * Computes a single NTP-style clock offset snapshot from a monotonic ping.
 * Assumes symmetric network delay (`rtt / 2`) around the midpoint.
 */
export function computeClockSnapshot(sample: ClockPingSample): ClockSyncSnapshot {
  const sendMs = toSafeIntegerMs(sample.clientSendMonoMs, "clientSendMonoMs");
  const receiveMs = toSafeIntegerMs(sample.clientReceiveMonoMs, "clientReceiveMonoMs");
  const serverMs = toSafeIntegerMs(sample.serverTimeUtcMs, "serverTimeUtcMs");

  if (receiveMs < sendMs) {
    throw new RangeError("clientReceiveMonoMs must be >= clientSendMonoMs");
  }

  const rttMs = receiveMs - sendMs;
  const midpointMonoMs = sendMs + Math.trunc(rttMs / 2);
  const offsetMs = serverMs - midpointMonoMs;

  return {
    offsetMs,
    rttMs,
    anchoredAtMonoMs: receiveMs,
  };
}

function isValidPingSample(sample: ClockPingSample): boolean {
  const sendMs = Math.trunc(sample.clientSendMonoMs);
  const receiveMs = Math.trunc(sample.clientReceiveMonoMs);
  const serverMs = Math.trunc(sample.serverTimeUtcMs);
  return (
    Number.isSafeInteger(sendMs) &&
    Number.isSafeInteger(receiveMs) &&
    Number.isSafeInteger(serverMs) &&
    receiveMs >= sendMs
  );
}

/** Seed value for the slowest round trip a clock ping may have and still count (ms). */
export const DEFAULT_SERVER_CLOCK_MAX_RTT_MS = 5_000;

/**
 * Filters invalid ping samples and selects the minimum-RTT snapshot, which
 * minimizes asymmetric network-queue jitter on wireless and mobile links.
 */
export function selectBestClockSnapshot(
  samples: readonly ClockPingSample[],
  maxAcceptableRttMs = DEFAULT_SERVER_CLOCK_MAX_RTT_MS,
): ClockSyncSnapshot | null {
  const maxRtt = toSafeIntegerMs(maxAcceptableRttMs, "maxAcceptableRttMs");
  if (maxRtt < 0) {
    throw new RangeError("maxAcceptableRttMs must be non-negative");
  }

  let best: ClockSyncSnapshot | null = null;
  for (const sample of samples) {
    if (!isValidPingSample(sample)) {
      continue;
    }
    const candidate = computeClockSnapshot(sample);
    if (candidate.rttMs > maxRtt) {
      continue;
    }
    if (best === null || candidate.rttMs < best.rttMs) {
      best = candidate;
    }
  }

  return best;
}

/**
 * Converts a monotonic client timestamp into estimated UTC server time.
 */
export function toServerTimeUtcMs(
  clientMonoMs: number,
  snapshot: ClockSyncSnapshot,
): number {
  const monoMs = toSafeIntegerMs(clientMonoMs, "clientMonoMs");
  const offsetMs = toSafeIntegerMs(snapshot.offsetMs, "snapshot.offsetMs");
  return monoMs + offsetMs;
}

/**
 * Clamps an integer value inclusively between `min` and `max`.
 */
export function clampInteger(value: number, min: number, max: number): number {
  const intVal = toSafeIntegerMs(value, "value");
  const intMin = toSafeIntegerMs(min, "min");
  const intMax = toSafeIntegerMs(max, "max");
  if (intMin > intMax) {
    throw new RangeError("min must be <= max");
  }
  if (intVal < intMin) {
    return intMin;
  }
  if (intVal > intMax) {
    return intMax;
  }
  return intVal;
}

/**
 * Computes remaining playback duration in integer milliseconds, clamped to zero.
 */
export function computeRemainingMs(
  trackStartUtcMs: number,
  durationMs: number,
  nowUtcMs: number,
): number {
  const startMs = toSafeIntegerMs(trackStartUtcMs, "trackStartUtcMs");
  const totalMs = toSafeIntegerMs(durationMs, "durationMs");
  const currentMs = toSafeIntegerMs(nowUtcMs, "nowUtcMs");

  if (totalMs < 0) {
    throw new RangeError("durationMs must be non-negative");
  }
  if (currentMs <= startMs) {
    return totalMs;
  }
  const elapsedMs = currentMs - startMs;
  if (elapsedMs >= totalMs) {
    return 0;
  }
  return totalMs - elapsedMs;
}

/**
 * Computes integer progress in permille (`0..1000`) for UI progress bars
 * without exposing floating-point rounding drift.
 */
export function computeProgressPermille(
  elapsedMs: number,
  durationMs: number,
): number {
  const elapsed = toSafeIntegerMs(elapsedMs, "elapsedMs");
  const total = toSafeIntegerMs(durationMs, "durationMs");

  if (total <= 0) {
    return 0;
  }
  const clampedElapsed = clampInteger(elapsed, 0, total);
  return Math.trunc((clampedElapsed * 1000) / total);
}
