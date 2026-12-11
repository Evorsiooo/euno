/**
 * Clean-room playback drift servo with browser-engine-specific protections.
 *
 * Compares authoritative server schedule progress against the deck's media
 * position (already moved forward to "now" by the caller) and emits safe rate-nudges, hard seeks, or deferred-seek decisions
 * tailored to `standard`, `webkit`, and `firefox` media engines.
 */
import { toSafeIntegerMs } from "../clock/serverClock";
import { type MediaMs } from "../clock/time";
import { type BrowserEngineProfile } from "./types";

/** Tunable thresholds and rate-clamping bounds for {@link evaluatePlaybackDrift}. */
export interface DriftServoConfig {
  /** Tolerance band (ms) within which no rate nudge or seek is issued. */
  readonly deadbandMs?: number;
  /** Absolute drift (ms) above which a hard seek is preferred over rate nudging. */
  readonly hardSeekThresholdMs?: number;
  /** WebKit guard: minimum ms after load before allowing seeks. */
  readonly minSettleAfterLoadMs?: number;
  /** WebKit guard: minimum ms between consecutive seeks on the same deck. */
  readonly seekCooldownMs?: number;
  /** Minimum clamped `playbackRate` for `standard` engines. */
  readonly standardRateMin?: number;
  /** Maximum clamped `playbackRate` for `standard` engines. */
  readonly standardRateMax?: number;
  /** Proportional rate gain per ms of drift for `standard` engines. */
  readonly standardRateGainPerMs?: number;
  /** Minimum clamped `playbackRate` for `firefox` / `webkit` nudges. */
  readonly conservativeRateMin?: number;
  /** Maximum clamped `playbackRate` for `firefox` / `webkit` nudges. */
  readonly conservativeRateMax?: number;
}

/** Input required to evaluate drift on a single playing deck. */
export interface DriftEvaluationInput {
  /** Active browser engine profile. */
  readonly engineProfile: BrowserEngineProfile;
  /** Where the schedule says the deck should be right now. */
  readonly expectedPositionMs: MediaMs;
  /**
   * Where the deck is right now: the last reported position moved forward by the
   * time since that report, at the deck's rate. Comparing a stale report to the
   * current schedule would read as drift on perfectly synced playback.
   */
  readonly actualPositionMs: MediaMs;
  /** Rate currently set on the deck. */
  readonly playbackRate: number;
  /**
   * Rate the schedule plans for the deck right now (tempo matching), default `1`.
   * Corrections are made around it: nudges stay within the usual margin of this rate
   * and a deck sitting on it needs no nudge.
   */
  readonly plannedRate?: number;
  /** Monotonic ms since the deck was loaded. */
  readonly sinceLoadMs: number;
  /** Monotonic ms since the last seek on this deck, or `null` if none. */
  readonly sinceSeekMs: number | null;
}

/** Reason a seek was deferred instead of executed immediately. */
export type DeferSeekReason = "settling_after_load" | "seek_cooldown";

/** Pure drift correction decision returned by {@link evaluatePlaybackDrift}. */
export type DriftCorrection =
  | {
      readonly kind: "noop";
      readonly driftMs: number;
      readonly expectedPositionMs: number;
    }
  | {
      readonly kind: "rate_nudge";
      readonly playbackRate: number;
      readonly driftMs: number;
      readonly expectedPositionMs: number;
    }
  | {
      readonly kind: "seek";
      readonly positionMs: number;
      readonly driftMs: number;
      readonly expectedPositionMs: number;
    }
  | {
      readonly kind: "defer_seek";
      readonly reason: DeferSeekReason;
      readonly driftMs: number;
      readonly expectedPositionMs: number;
      readonly retryAfterMs: number;
    };

interface ResolvedServoConfig {
  readonly deadbandMs: number;
  readonly hardSeekThresholdMs: number;
  readonly minSettleAfterLoadMs: number;
  readonly seekCooldownMs: number;
  readonly standardRateMin: number;
  readonly standardRateMax: number;
  readonly standardRateGainPerMs: number;
  readonly conservativeRateMin: number;
  readonly conservativeRateMax: number;
}

/** Seed values for the drift servo settings. A station's saved settings replace them. */
export const DEFAULT_DRIFT_SERVO_CONFIG: Required<DriftServoConfig> = {
  deadbandMs: 40,
  hardSeekThresholdMs: 1_500,
  minSettleAfterLoadMs: 1_500,
  seekCooldownMs: 3_000,
  standardRateMin: 0.97,
  standardRateMax: 1.03,
  standardRateGainPerMs: 0.0001,
  conservativeRateMin: 0.985,
  conservativeRateMax: 1.015,
};

function assertRateBounds(minRate: number, maxRate: number, label: string): void {
  if (!Number.isFinite(minRate) || !Number.isFinite(maxRate) || minRate <= 0 || minRate > maxRate) {
    throw new RangeError(`${label} rate bounds must be finite, > 0, and min <= max`);
  }
}

function resolveNonNegInt(value: number | undefined, fallback: number, label: string): number {
  const intVal = toSafeIntegerMs(value ?? fallback, label);
  return Math.max(0, intVal);
}

function resolveRateConfig(config: DriftServoConfig): Pick<
  ResolvedServoConfig,
  "standardRateMin" | "standardRateMax" | "standardRateGainPerMs" | "conservativeRateMin" | "conservativeRateMax"
> {
  const standardRateMin = config.standardRateMin ?? DEFAULT_DRIFT_SERVO_CONFIG.standardRateMin;
  const standardRateMax = config.standardRateMax ?? DEFAULT_DRIFT_SERVO_CONFIG.standardRateMax;
  const conservativeRateMin = config.conservativeRateMin ?? DEFAULT_DRIFT_SERVO_CONFIG.conservativeRateMin;
  const conservativeRateMax = config.conservativeRateMax ?? DEFAULT_DRIFT_SERVO_CONFIG.conservativeRateMax;
  const standardRateGainPerMs = config.standardRateGainPerMs ?? DEFAULT_DRIFT_SERVO_CONFIG.standardRateGainPerMs;
  assertRateBounds(standardRateMin, standardRateMax, "standard");
  assertRateBounds(conservativeRateMin, conservativeRateMax, "conservative");
  if (!Number.isFinite(standardRateGainPerMs) || standardRateGainPerMs < 0) {
    throw new RangeError("standardRateGainPerMs must be finite and >= 0");
  }
  return {
    standardRateMin,
    standardRateMax,
    standardRateGainPerMs,
    conservativeRateMin,
    conservativeRateMax,
  };
}

function resolveConfig(config: DriftServoConfig = {}): ResolvedServoConfig {
  const deadbandMs = toSafeIntegerMs(config.deadbandMs ?? DEFAULT_DRIFT_SERVO_CONFIG.deadbandMs, "deadbandMs");
  const hardSeekThresholdMs = toSafeIntegerMs(
    config.hardSeekThresholdMs ?? DEFAULT_DRIFT_SERVO_CONFIG.hardSeekThresholdMs,
    "hardSeekThresholdMs",
  );
  if (deadbandMs < 0 || hardSeekThresholdMs < deadbandMs) {
    throw new RangeError("deadbandMs must be >= 0 and <= hardSeekThresholdMs");
  }
  return {
    deadbandMs,
    hardSeekThresholdMs,
    minSettleAfterLoadMs: resolveNonNegInt(config.minSettleAfterLoadMs, DEFAULT_DRIFT_SERVO_CONFIG.minSettleAfterLoadMs, "minSettleAfterLoadMs"),
    seekCooldownMs: resolveNonNegInt(config.seekCooldownMs, DEFAULT_DRIFT_SERVO_CONFIG.seekCooldownMs, "seekCooldownMs"),
    ...resolveRateConfig(config),
  };
}

function clampRate(rate: number, minRate: number, maxRate: number): number {
  if (rate < minRate) {
    return minRate;
  }
  if (rate > maxRate) {
    return maxRate;
  }
  return Math.round(rate * 10_000) / 10_000;
}

function checkWebkitSeekGuard(
  input: DriftEvaluationInput,
  driftMs: number,
  expectedPositionMs: number,
  cfg: ResolvedServoConfig,
): DriftCorrection | null {
  // Assumption carried over from the first version, NOT yet verified against
  // real WebKit: seeks right after load or right after another seek may be
  // ignored or mis-applied, so they are spaced out and the caller retries later.
  // The real-browser test for this is tracked in the roadmap.
  if (input.sinceLoadMs < cfg.minSettleAfterLoadMs) {
    return {
      kind: "defer_seek",
      reason: "settling_after_load",
      driftMs,
      expectedPositionMs,
      retryAfterMs: cfg.minSettleAfterLoadMs - input.sinceLoadMs,
    };
  }
  if (input.sinceSeekMs !== null && input.sinceSeekMs < cfg.seekCooldownMs) {
    return {
      kind: "defer_seek",
      reason: "seek_cooldown",
      driftMs,
      expectedPositionMs,
      retryAfterMs: cfg.seekCooldownMs - input.sinceSeekMs,
    };
  }
  return null;
}

function computeFirefoxCoarseRate(driftMs: number, cfg: ResolvedServoConfig): number {
  const halfStep = (cfg.conservativeRateMax - 1) * 0.5;
  const fullDelta = Math.abs(driftMs) >= cfg.hardSeekThresholdMs * 0.4 ? cfg.conservativeRateMax - 1 : halfStep;
  const target = driftMs > 0 ? 1 + fullDelta : 1 - fullDelta;
  return clampRate(target, cfg.conservativeRateMin, cfg.conservativeRateMax);
}

function evaluateWithinSoftBand(
  engineProfile: BrowserEngineProfile,
  driftMs: number,
  expectedPositionMs: number,
  cfg: ResolvedServoConfig,
): DriftCorrection {
  if (engineProfile === "firefox") {
    return {
      kind: "rate_nudge",
      playbackRate: computeFirefoxCoarseRate(driftMs, cfg),
      driftMs,
      expectedPositionMs,
    };
  }
  if (engineProfile === "webkit") {
    const rawRate = 1 + driftMs * cfg.standardRateGainPerMs;
    return {
      kind: "rate_nudge",
      playbackRate: clampRate(rawRate, cfg.conservativeRateMin, cfg.conservativeRateMax),
      driftMs,
      expectedPositionMs,
    };
  }
  const rawRate = 1 + driftMs * cfg.standardRateGainPerMs;
  return {
    kind: "rate_nudge",
    playbackRate: clampRate(rawRate, cfg.standardRateMin, cfg.standardRateMax),
    driftMs,
    expectedPositionMs,
  };
}

/**
 * Evaluates playback drift for a single deck against the authoritative server
 * schedule and returns a pure {@link DriftCorrection} action.
 */
export function evaluatePlaybackDrift(
  input: DriftEvaluationInput,
  config: DriftServoConfig = {},
): DriftCorrection {
  const cfg = resolveConfig(config);
  const expectedPositionMs = input.expectedPositionMs;
  const driftMs = expectedPositionMs - input.actualPositionMs;
  const absDriftMs = Math.abs(driftMs);
  const planned = input.plannedRate ?? 1;

  if (absDriftMs <= cfg.deadbandMs) {
    if (Math.abs(input.playbackRate - planned) > 1e-6) {
      return { kind: "rate_nudge", playbackRate: planned, driftMs, expectedPositionMs };
    }
    return { kind: "noop", driftMs, expectedPositionMs };
  }

  if (absDriftMs <= cfg.hardSeekThresholdMs) {
    const nudge = evaluateWithinSoftBand(input.engineProfile, driftMs, expectedPositionMs, cfg);
    // The nudge is computed around 1; move it to sit around the planned rate, with the same margin.
    return nudge.kind === "rate_nudge" ? { ...nudge, playbackRate: Math.round((nudge.playbackRate + planned - 1) * 10_000) / 10_000 } : nudge;
  }

  if (input.engineProfile === "webkit") {
    const deferred = checkWebkitSeekGuard(input, driftMs, expectedPositionMs, cfg);
    if (deferred !== null) {
      return deferred;
    }
  }

  return { kind: "seek", positionMs: expectedPositionMs, driftMs, expectedPositionMs };
}
