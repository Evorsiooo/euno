/**
 * Pure clock-staleness tracking and audio-output hardware clock anchoring.
 *
 * Isolates hardware audio presentation timestamps (`contextTimeSec`) and
 * wake/network recovery flags from browser/DOM APIs so `core/` stays purely
 * deterministic and unit-testable.
 */
import {
  computeClockSnapshot,
  selectBestClockSnapshot,
  toSafeIntegerMs,
  toServerTimeUtcMs,
  type ClockPingSample,
  type ClockSyncSnapshot,
} from "./serverClock";

/** Configuration options for {@link ServerClockTracker}. */
export interface ServerClockTrackerConfig {
  /** Maximum age in ms before the active sync snapshot is considered stale. */
  readonly staleAfterMs?: number;
  /** Maximum acceptable RTT in ms when filtering ping samples. */
  readonly maxAcceptableRttMs?: number;
  /** Maximum number of recent valid snapshots retained for RTT selection. */
  readonly maxHistorySize?: number;
}

/** Result of evaluating hardware audio clock slip against monotonic time. */
export interface OutputClockSlipCheck {
  /** Signed slip in ms (`hardwareElapsedMs - monoElapsedMs`). */
  readonly slipMs: number;
  /** Absolute slip magnitude in ms. */
  readonly absSlipMs: number;
  /** Whether `absSlipMs` exceeds the configured threshold. */
  readonly exceeded: boolean;
}

/** Input parameters for anchoring an audio output hardware clock. */
export interface AudioOutputAnchorInput {
  /** AudioContext current/output timestamp in seconds (non-negative finite). */
  readonly contextTimeSec: number;
  /** Hardware output latency in ms (non-negative, default `0`). */
  readonly outputLatencyMs?: number;
  /** Monotonic client timestamp in ms when `contextTimeSec` was sampled. */
  readonly clientMonoMs: number;
  /** Authoritative server clock sync snapshot. */
  readonly clockSnapshot: ClockSyncSnapshot;
}

/** Seed values for the clock settings. A station's saved settings replace them. */
export const DEFAULT_STALE_AFTER_MS = 60_000;
export const DEFAULT_MAX_RTT_MS = 5_000;
export const DEFAULT_MAX_HISTORY = 8;

function requirePositiveInt(value: number, label: string): number {
  const intVal = toSafeIntegerMs(value, label);
  if (intVal <= 0) {
    throw new RangeError(`${label} must be > 0`);
  }
  return intVal;
}

function requireNonNegativeInt(value: number, label: string): number {
  const intVal = toSafeIntegerMs(value, label);
  if (intVal < 0) {
    throw new RangeError(`${label} must be non-negative`);
  }
  return intVal;
}

/**
 * Converts a Web Audio `contextTimeSec` reading into rounded integer
 * milliseconds, rejecting negative, NaN, or infinite values.
 */
export function contextTimeSecToMs(contextTimeSec: number): number {
  if (!Number.isFinite(contextTimeSec)) {
    throw new RangeError("contextTimeSec must be a finite number");
  }
  if (contextTimeSec < 0) {
    throw new RangeError("contextTimeSec must be non-negative");
  }
  const rounded = Math.round(contextTimeSec * 1_000);
  if (!Number.isSafeInteger(rounded)) {
    throw new RangeError("contextTimeSec exceeds safe integer millisecond bounds");
  }
  return rounded === 0 ? 0 : rounded;
}

/**
 * Tracks RTT-filtered {@link ClockSyncSnapshot} history, clock staleness, and
 * immediate resync triggers on tab wake (`visibilitychange`) or `online` recovery.
 */
export class ServerClockTracker {
  /** Age threshold in ms after which the clock requires resynchronization. */
  public readonly staleAfterMs: number;
  /** Maximum acceptable ping RTT in ms. */
  public readonly maxAcceptableRttMs: number;
  /** Maximum bounded history entries kept in memory. */
  public readonly maxHistorySize: number;

  private history: ClockSyncSnapshot[] = [];
  private activeSnapshot: ClockSyncSnapshot | null = null;
  private lastSyncMonoMsValue: number | null = null;
  private needsImmediateResyncFlag = false;

  constructor(config: ServerClockTrackerConfig = {}) {
    this.staleAfterMs = requirePositiveInt(
      config.staleAfterMs ?? DEFAULT_STALE_AFTER_MS,
      "staleAfterMs",
    );
    this.maxAcceptableRttMs = requireNonNegativeInt(
      config.maxAcceptableRttMs ?? DEFAULT_MAX_RTT_MS,
      "maxAcceptableRttMs",
    );
    this.maxHistorySize = requirePositiveInt(
      config.maxHistorySize ?? DEFAULT_MAX_HISTORY,
      "maxHistorySize",
    );
  }

  /** Monotonic timestamp (ms) of the latest accepted sync sample, or `null`. */
  public get lastSyncMonoMs(): number | null {
    return this.lastSyncMonoMsValue;
  }

  /** Whether wake or network recovery flagged an immediate resync request. */
  public get needsImmediateResync(): boolean {
    return this.needsImmediateResyncFlag;
  }

  /** Returns the active lowest-RTT snapshot, or `null` if never synced. */
  public getSnapshot(): ClockSyncSnapshot | null {
    return this.activeSnapshot;
  }

  /** Returns a shallow copy of retained valid snapshots (oldest to newest). */
  public getHistory(): readonly ClockSyncSnapshot[] {
    return [...this.history];
  }

  /**
   * Marks that the client resumed from background/sleep or regained network
   * connectivity, forcing {@link isClockStale} to `true` until a fresh sync lands.
   */
  public markWakeOrNetworkRecovery(): void {
    this.needsImmediateResyncFlag = true;
  }

  /**
   * Returns `true` when no snapshot exists, wake/network recovery requested a
   * resync, or `nowMonoMs - lastSyncMonoMs >= staleAfterMs`.
   */
  public isClockStale(nowMonoMs: number): boolean {
    const nowMs = toSafeIntegerMs(nowMonoMs, "nowMonoMs");
    if (this.needsImmediateResyncFlag || this.lastSyncMonoMsValue === null) {
      return true;
    }
    return nowMs - this.lastSyncMonoMsValue >= this.staleAfterMs;
  }

  /**
   * Records a single ping sample. Throws `RangeError` on non-finite or inverted
   * timestamps. Rejects samples above `maxAcceptableRttMs` (returns `null`).
   */
  public recordSample(sample: ClockPingSample): ClockSyncSnapshot | null {
    const candidate = computeClockSnapshot(sample);
    if (candidate.rttMs > this.maxAcceptableRttMs) {
      return null;
    }
    this.acceptSnapshot(candidate);
    return candidate;
  }

  /**
   * Filters a batch of ping samples, selects the lowest-RTT valid snapshot,
   * and anchors it if accepted. Returns the selected snapshot or `null`.
   */
  public recordSamples(samples: readonly ClockPingSample[]): ClockSyncSnapshot | null {
    const best = selectBestClockSnapshot(samples, this.maxAcceptableRttMs);
    if (best === null) {
      return null;
    }
    this.acceptSnapshot(best);
    return best;
  }

  /**
   * Estimates server UTC time (ms) from a monotonic timestamp using the active
   * snapshot, or returns `null` if no snapshot is available.
   */
  public estimateServerTimeUtcMs(clientMonoMs: number): number | null {
    if (this.activeSnapshot === null) {
      return null;
    }
    return toServerTimeUtcMs(clientMonoMs, this.activeSnapshot);
  }

  private acceptSnapshot(snapshot: ClockSyncSnapshot): void {
    if (this.needsImmediateResyncFlag) {
      // Discard pre-wake/offline snapshots so OS sleep skew is never sticky.
      this.history = [];
    } else {
      const cutoffMonoMs = snapshot.anchoredAtMonoMs - this.staleAfterMs;
      this.history = this.history.filter((entry) => entry.anchoredAtMonoMs > cutoffMonoMs);
    }

    this.history.push(snapshot);
    if (this.history.length > this.maxHistorySize) {
      this.history = this.history.slice(this.history.length - this.maxHistorySize);
    }

    this.lastSyncMonoMsValue = snapshot.anchoredAtMonoMs;
    this.needsImmediateResyncFlag = false;
    this.activeSnapshot = pickLowestRttSnapshot(this.history);
  }
}

function pickLowestRttSnapshot(history: readonly ClockSyncSnapshot[]): ClockSyncSnapshot | null {
  let best: ClockSyncSnapshot | null = null;
  for (const entry of history) {
    if (best === null || entry.rttMs <= best.rttMs) {
      best = entry;
    }
  }
  return best;
}

/**
 * Anchors a Web Audio hardware output timestamp (`contextTimeSec` + optional
 * `outputLatencyMs`) to monotonic and server UTC clocks for sample-accurate
 * bidirectional conversion and hardware clock-slip detection.
 */
export class AudioOutputClockAnchor {
  /** Anchored audio context timestamp in integer ms. */
  public readonly contextTimeMs: number;
  /** Hardware output latency in non-negative integer ms. */
  public readonly outputLatencyMs: number;
  /** Monotonic client timestamp (integer ms) when the anchor was captured. */
  public readonly clientMonoMs: number;
  /** Server UTC timestamp (integer ms) when the anchored frame hits speakers. */
  public readonly anchoredServerTimeUtcMs: number;

  constructor(input: AudioOutputAnchorInput) {
    this.contextTimeMs = contextTimeSecToMs(input.contextTimeSec);
    this.outputLatencyMs = requireNonNegativeInt(
      input.outputLatencyMs ?? 0,
      "outputLatencyMs",
    );
    this.clientMonoMs = toSafeIntegerMs(input.clientMonoMs, "clientMonoMs");
    this.anchoredServerTimeUtcMs = toServerTimeUtcMs(
      this.clientMonoMs + this.outputLatencyMs,
      input.clockSnapshot,
    );
  }

  /**
   * Maps a hardware audio `contextTimeSec` reading into estimated speaker
   * presentation time in UTC milliseconds.
   */
  public contextTimeSecToServerUtcMs(contextTimeSec: number): number {
    const ctMs = contextTimeSecToMs(contextTimeSec);
    const deltaMs = ctMs - this.contextTimeMs;
    return this.anchoredServerTimeUtcMs + deltaMs;
  }

  /**
   * Maps a target speaker presentation UTC timestamp (ms) into the
   * corresponding audio context time in integer milliseconds.
   */
  public serverUtcMsToContextTimeMs(serverTimeUtcMs: number): number {
    const targetUtcMs = toSafeIntegerMs(serverTimeUtcMs, "serverTimeUtcMs");
    const deltaMs = targetUtcMs - this.anchoredServerTimeUtcMs;
    return this.contextTimeMs + deltaMs;
  }

  /**
   * Maps a target speaker presentation UTC timestamp (ms) into audio context
   * seconds (`contextTimeMs / 1_000`).
   */
  public serverUtcMsToContextTimeSec(serverTimeUtcMs: number): number {
    return this.serverUtcMsToContextTimeMs(serverTimeUtcMs) / 1_000;
  }

  /**
   * Computes signed hardware clock slip in integer ms relative to the monotonic
   * clock (`(observedContextMs - anchor.contextTimeMs) - (observedMonoMs - anchor.clientMonoMs)`).
   * Negative values indicate audio hardware stalled/suspended or slipped behind.
   */
  public detectOutputClockSlipMs(
    observedContextTimeSec: number,
    observedClientMonoMs: number,
  ): number {
    const observedCtMs = contextTimeSecToMs(observedContextTimeSec);
    const observedMonoMs = toSafeIntegerMs(observedClientMonoMs, "observedClientMonoMs");
    const hardwareElapsedMs = observedCtMs - this.contextTimeMs;
    const monoElapsedMs = observedMonoMs - this.clientMonoMs;
    return hardwareElapsedMs - monoElapsedMs;
  }

  /**
   * Evaluates hardware clock slip against `maxSlipMs` (non-negative integer ms).
   */
  public checkOutputClockSlip(
    observedContextTimeSec: number,
    observedClientMonoMs: number,
    maxSlipMs: number,
  ): OutputClockSlipCheck {
    const thresholdMs = requireNonNegativeInt(maxSlipMs, "maxSlipMs");
    const slipMs = this.detectOutputClockSlipMs(observedContextTimeSec, observedClientMonoMs);
    const absSlipMs = Math.abs(slipMs);
    return {
      slipMs,
      absSlipMs,
      exceeded: absSlipMs > thresholdMs,
    };
  }
}
