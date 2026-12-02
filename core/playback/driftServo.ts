/**
 * Clean-room playback drift servo with browser-engine-specific protections.
 *
 * Compares authoritative server schedule progress against observed deck media
 * position and emits safe rate-nudges, hard seeks, or deferred-seek decisions
 * tailored to `standard`, `webkit`, and `firefox` media engines.
 */
import { clampInteger, toSafeIntegerMs } from "../clock/serverClock";
import {
  type BrowserEngineProfile,
  type DeckSnapshot,
  type ScheduledTimelineItem,
} from "./types";

/** Tunable thresholds and rate-clamping bounds for {@link evaluatePlaybackDrift}. */
export interface DriftServoConfig {
  /** Tolerance band (ms) within which no rate nudge or seek is issued. */
  readonly deadbandMs?: number;
  /** Absolute drift (ms) above which a hard seek is preferred over rate nudging. */
  readonly hardSeekThresholdMs?: number;
  /** WebKit guard: minimum ms after `loadedAtMonoMs` before allowing seeks. */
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

/** Input snapshot required to evaluate drift on a single deck. */
export interface DriftEvaluationInput {
  /** Active browser engine profile. */
  readonly engineProfile: BrowserEngineProfile;
  /** Authoritative scheduled item expected on `deck`. */
  readonly item: ScheduledTimelineItem;
  /** Observed snapshot of the deck playing `item`. */
  readonly deck: DeckSnapshot;
  /** Estimated current server UTC time in integer ms. */
  readonly serverNowUtcMs: number;
  /** Current monotonic client timestamp in integer ms. */
  readonly nowMonoMs: number;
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

const DEFAULT_CONFIG: ResolvedServoConfig = {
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
  const standardRateMin = config.standardRateMin ?? DEFAULT_CONFIG.standardRateMin;
  const standardRateMax = config.standardRateMax ?? DEFAULT_CONFIG.standardRateMax;
  const conservativeRateMin = config.conservativeRateMin ?? DEFAULT_CONFIG.conservativeRateMin;
  const conservativeRateMax = config.conservativeRateMax ?? DEFAULT_CONFIG.conservativeRateMax;
  const standardRateGainPerMs = config.standardRateGainPerMs ?? DEFAULT_CONFIG.standardRateGainPerMs;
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
  const deadbandMs = toSafeIntegerMs(config.deadbandMs ?? DEFAULT_CONFIG.deadbandMs, "deadbandMs");
  const hardSeekThresholdMs = toSafeIntegerMs(
    config.hardSeekThresholdMs ?? DEFAULT_CONFIG.hardSeekThresholdMs,
    "hardSeekThresholdMs",
  );
  if (deadbandMs < 0 || hardSeekThresholdMs < deadbandMs) {
    throw new RangeError("deadbandMs must be >= 0 and <= hardSeekThresholdMs");
  }
  return {
    deadbandMs,
    hardSeekThresholdMs,
    minSettleAfterLoadMs: resolveNonNegInt(config.minSettleAfterLoadMs, DEFAULT_CONFIG.minSettleAfterLoadMs, "minSettleAfterLoadMs"),
    seekCooldownMs: resolveNonNegInt(config.seekCooldownMs, DEFAULT_CONFIG.seekCooldownMs, "seekCooldownMs"),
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

/**
 * Computes the expected media playback offset in integer milliseconds for
 * `item` at `serverNowUtcMs`, clamped to `[trimStartMs, trimStartMs + durationMs]`.
 */
export function computeExpectedMediaPositionMs(
  item: ScheduledTimelineItem,
  serverNowUtcMs: number,
): number {
  const nowUtc = toSafeIntegerMs(serverNowUtcMs, "serverNowUtcMs");
  const startUtc = toSafeIntegerMs(item.startUtcMs, "item.startUtcMs");
  const trimStart = toSafeIntegerMs(item.trimStartMs, "item.trimStartMs");
  const duration = toSafeIntegerMs(item.durationMs, "item.durationMs");

  if (trimStart < 0 || duration < 0) {
    throw new RangeError("item trimStartMs and durationMs must be non-negative");
  }

  const rawPosition = nowUtc - startUtc + trimStart;
  return clampInteger(rawPosition, trimStart, trimStart + duration);
}

function checkWebkitSeekGuard(
  deck: DeckSnapshot,
  nowMonoMs: number,
  driftMs: number,
  expectedPositionMs: number,
  cfg: ResolvedServoConfig,
): DriftCorrection | null {
  if (deck.loadedAtMonoMs === null) {
    return {
      kind: "defer_seek",
      reason: "settling_after_load",
      driftMs,
      expectedPositionMs,
      retryAfterMs: cfg.minSettleAfterLoadMs,
    };
  }
  const sinceLoadMs = Math.max(0, nowMonoMs - deck.loadedAtMonoMs);
  if (sinceLoadMs < cfg.minSettleAfterLoadMs) {
    return {
      kind: "defer_seek",
      reason: "settling_after_load",
      driftMs,
      expectedPositionMs,
      retryAfterMs: cfg.minSettleAfterLoadMs - sinceLoadMs,
    };
  }
  if (deck.lastSeekAtMonoMs !== null) {
    const sinceSeekMs = Math.max(0, nowMonoMs - deck.lastSeekAtMonoMs);
    if (sinceSeekMs < cfg.seekCooldownMs) {
      return {
        kind: "defer_seek",
        reason: "seek_cooldown",
        driftMs,
        expectedPositionMs,
        retryAfterMs: cfg.seekCooldownMs - sinceSeekMs,
      };
    }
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
  const nowMonoMs = toSafeIntegerMs(input.nowMonoMs, "nowMonoMs");
  const expectedPositionMs = computeExpectedMediaPositionMs(input.item, input.serverNowUtcMs);

  if (!input.deck.ready || !input.deck.playing || input.deck.itemId !== input.item.itemId) {
    return { kind: "noop", driftMs: 0, expectedPositionMs };
  }

  const actualPositionMs = toSafeIntegerMs(input.deck.mediaPositionMs, "deck.mediaPositionMs");
  const driftMs = expectedPositionMs - actualPositionMs;
  const absDriftMs = Math.abs(driftMs);

  if (absDriftMs <= cfg.deadbandMs) {
    if (Math.abs(input.deck.playbackRate - 1) > 1e-6) {
      return { kind: "rate_nudge", playbackRate: 1, driftMs, expectedPositionMs };
    }
    return { kind: "noop", driftMs, expectedPositionMs };
  }

  if (absDriftMs <= cfg.hardSeekThresholdMs) {
    return evaluateWithinSoftBand(input.engineProfile, driftMs, expectedPositionMs, cfg);
  }

  if (input.engineProfile === "webkit") {
    const deferred = checkWebkitSeekGuard(input.deck, nowMonoMs, driftMs, expectedPositionMs, cfg);
    if (deferred !== null) {
      return deferred;
    }
  }

  return {
    kind: "seek",
    positionMs: expectedPositionMs,
    driftMs,
    expectedPositionMs,
  };
}
