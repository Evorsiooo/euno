/**
 * Tunable settings for the playback machine. Every value has a default and is
 * a tuning choice, not a product rule, so a station or host may override it.
 */
import { DEFAULT_TARGET_LUFS } from "../automix/loudness";
import { MINIMAL_TIER_MAX_CROSSFADE_MS } from "../automix/transitionPlanner";
import { type DriftServoConfig } from "./driftServo";

/** Optional overrides for {@link resolvePlaybackConfig}. All times are integer ms. */
export interface PlaybackMachineConfig {
  /**
   * Start loading the next item this long before it starts (default 90000).
   * Long on purpose: a background tab may only wake its timers once a minute, so
   * the load has to begin on the first wake that falls inside this window.
   */
  readonly preloadLeadMs?: number;
  /** Give up on the next item's fade after this many failed loads and cut instead (default 2). */
  readonly maxLoadAttempts?: number;
  /** No position change for this long on a playing deck means it stalled (default 8000). */
  readonly stallThresholdMs?: number;
  /** A deck that has not become ready after this long counts as failed (default 15000). */
  readonly loadTimeoutMs?: number;
  /** A fade that would start later than this after its scheduled time is replaced by a cut (default 250). */
  readonly lateFadeToleranceMs?: number;
  /** Request more timeline when less than this remains (default 30000). */
  readonly timelineRefreshLeadMs?: number;
  /** Minimum gap between timeline requests (default 10000). */
  readonly timelineRefreshCooldownMs?: number;
  /** After waking, spread timeline requests over up to this long (default 3000). */
  readonly refreshJitterMaxMs?: number;
  /** How often drift is checked while playing (default 1000). */
  readonly driftCheckIntervalMs?: number;
  /** A position report older than this is too old to judge drift (default 1500). */
  readonly driftMaxSampleAgeMs?: number;
  /** A gap longer than this between runs means the page was suspended (default 5000). */
  readonly suspendGapMs?: number;
  /** Resync the server clock this often (default 300000). */
  readonly clockStaleAfterMs?: number;
  /** Station target loudness in LUFS (default is the loudness module's default). */
  readonly targetLufs?: number;
  /** First retry delay (default 1000). */
  readonly reconnectBaseDelayMs?: number;
  /** Longest retry delay (default 30000). */
  readonly reconnectMaxDelayMs?: number;
  /** Retry delay jitter ratio in `[0, 0.5]` (default 0.25). */
  readonly reconnectJitterRatio?: number;
  /** Retries before the machine reports `failed` (default 5). */
  readonly maxReconnectAttempts?: number;
  /** After the last quick retry, one more is made this much later (default 60000). Zero turns it off. */
  readonly lastRetryDelayMs?: number;
  /** A track must play this long without trouble before earlier retries are forgotten (default 5000). */
  readonly healthyRunMs?: number;
  /** Longest crossfade on a device in the lightest tier (default: the planner's). */
  readonly minimalMaxCrossfadeMs?: number;
  /** Drift servo tuning. */
  readonly driftServo?: DriftServoConfig;
}

/** {@link PlaybackMachineConfig} with every value filled in. */
export type ResolvedPlaybackConfig = Required<Omit<PlaybackMachineConfig, "driftServo">> & {
  readonly driftServo: DriftServoConfig | undefined;
};

/** Seed values for the playback settings. A station's saved settings replace them. */
export const DEFAULT_PLAYBACK_CONFIG: ResolvedPlaybackConfig = {
  preloadLeadMs: 90_000,
  maxLoadAttempts: 2,
  stallThresholdMs: 8_000,
  loadTimeoutMs: 15_000,
  lateFadeToleranceMs: 250,
  timelineRefreshLeadMs: 30_000,
  timelineRefreshCooldownMs: 10_000,
  refreshJitterMaxMs: 3_000,
  driftCheckIntervalMs: 1_000,
  driftMaxSampleAgeMs: 1_500,
  suspendGapMs: 5_000,
  clockStaleAfterMs: 300_000,
  targetLufs: DEFAULT_TARGET_LUFS,
  reconnectBaseDelayMs: 1_000,
  reconnectMaxDelayMs: 30_000,
  reconnectJitterRatio: 0.25,
  maxReconnectAttempts: 5,
  lastRetryDelayMs: 60_000,
  healthyRunMs: 5_000,
  minimalMaxCrossfadeMs: MINIMAL_TIER_MAX_CROSSFADE_MS,
  driftServo: undefined,
};

/** Settings that are periods or timeouts and so must be above zero. */
const POSITIVE: readonly (keyof ResolvedPlaybackConfig)[] = [
  "stallThresholdMs",
  "loadTimeoutMs",
  "driftCheckIntervalMs",
  "driftMaxSampleAgeMs",
  "suspendGapMs",
  "clockStaleAfterMs",
  "timelineRefreshCooldownMs",
  "reconnectBaseDelayMs",
];

/** Settings that may be zero but never negative. */
const NON_NEGATIVE: readonly (keyof ResolvedPlaybackConfig)[] = [
  "preloadLeadMs",
  "lateFadeToleranceMs",
  "timelineRefreshLeadMs",
  "refreshJitterMaxMs",
  "maxReconnectAttempts",
  "lastRetryDelayMs",
  "healthyRunMs",
  "minimalMaxCrossfadeMs",
];

function numberOf(config: ResolvedPlaybackConfig, key: keyof ResolvedPlaybackConfig): number {
  const value = config[key];
  return typeof value === "number" ? value : Number.NaN;
}

/** Fills in defaults. Throws `RangeError` on values that cannot work. */
export function resolvePlaybackConfig(config: PlaybackMachineConfig = {}): ResolvedPlaybackConfig {
  const defined = Object.fromEntries(Object.entries(config).filter(([, value]) => value !== undefined));
  const resolved: ResolvedPlaybackConfig = { ...DEFAULT_PLAYBACK_CONFIG, ...defined };
  const badPeriod = POSITIVE.some((key) => !(numberOf(resolved, key) > 0));
  const badSpan = NON_NEGATIVE.some((key) => !(numberOf(resolved, key) >= 0));
  if (badPeriod || badSpan || !(resolved.maxLoadAttempts >= 1) || !Number.isFinite(resolved.targetLufs)) {
    throw new RangeError("playback config values are out of range");
  }
  return resolved;
}
