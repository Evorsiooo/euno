import type { AfkGuardConfig, PlaybackMachineConfig, TierLadderConfig } from "../../../../core";
import { field } from "../../../entities/session/json";

/** What the player reads from the public settings answer (`GET /api/station-settings`). */
export type PlayerSettings = {
  readonly machine: PlaybackMachineConfig;
  readonly afk: AfkGuardConfig;
  readonly idleCheckIntervalMs: number;
  readonly deckPreRollMs: number;
  readonly rateRampStepMs: number;
  /** How many times the server's clock is read at each sync; the quickest answer wins. */
  readonly clockSamples: number;
  /** A clock answer slower than this is used only until a quicker one arrives. */
  readonly clockMaxRttMs: number;
  /** The fade when playback moves to another tab. */
  readonly handoffFadeMs: number;
  /** When a struggling device drops to a lighter mix; missing values keep the ladder's own. */
  readonly tiers: Partial<TierLadderConfig>;
  /** How often the player looks at how well the device is keeping up. */
  readonly healthSampleMs: number;
  /** The station's request time limit in seconds (the `station` group). */
  readonly requestTimeoutSeconds: number | undefined;
};

/**
 * What the player uses until the answer arrives, and when it never does. The same starting values as the server's
 * `player` group; an answer from the server always wins. The machine's own numbers are left out: the machine has its defaults.
 */
export const PLAYER_FALLBACK: PlayerSettings = {
  machine: {},
  afk: { enabled: false, idlePromptAfterMs: 7_200_000, autoPauseAfterPromptMs: 300_000 },
  idleCheckIntervalMs: 15_000,
  deckPreRollMs: 400,
  rateRampStepMs: 50,
  clockSamples: 3,
  clockMaxRttMs: 2_000,
  handoffFadeMs: 300,
  tiers: {},
  healthSampleMs: 5_000,
  requestTimeoutSeconds: undefined,
};

function numberIn(value: unknown, min: number, max: number): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : undefined;
}

const MACHINE_KEYS = [
  "preloadLeadMs",
  "maxLoadAttempts",
  "stallThresholdMs",
  "loadTimeoutMs",
  "lateFadeToleranceMs",
  "timelineRefreshLeadMs",
  "timelineRefreshCooldownMs",
  "refreshJitterMaxMs",
  "driftCheckIntervalMs",
  "driftMaxSampleAgeMs",
  "suspendGapMs",
  "clockStaleAfterMs",
  "reconnectBaseDelayMs",
  "reconnectMaxDelayMs",
  "reconnectJitterRatio",
  "maxReconnectAttempts",
  "lastRetryDelayMs",
  "healthyRunMs",
] as const;

const DRIFT_KEYS = [
  "deadbandMs",
  "hardSeekThresholdMs",
  "minSettleAfterLoadMs",
  "seekCooldownMs",
  "standardRateMin",
  "standardRateMax",
  "standardRateGainPerMs",
  "conservativeRateMin",
  "conservativeRateMax",
] as const;

const TIER_KEYS = [
  "stepDownCooldownMs",
  "stepUpCooldownMs",
  "stepDownSampleCount",
  "stepUpSampleCount",
  "pressureFrameDropRatio",
  "healthyFrameDropRatio",
  "pressureAudioGlitchCount",
  "healthyAudioGlitchCount",
  "pressureEventLoopLagMs",
  "healthyEventLoopLagMs",
] as const;

function numbersOf(source: unknown, keys: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const key of keys) {
    const value = numberIn(field(source, key), 0, Number.MAX_SAFE_INTEGER);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** Reads the public settings answer. A missing or wrongly typed value keeps its fallback. Exported for tests. */
export function playerSettingsFromAnswer(body: unknown): PlayerSettings {
  const driftServo = numbersOf(field(body, "settings", "driftServo"), DRIFT_KEYS);
  const machine = {
    ...numbersOf(field(body, "settings", "playback"), MACHINE_KEYS),
    ...(Object.keys(driftServo).length === 0 ? {} : { driftServo }),
    ...numbersOf(field(body, "settings", "transitions"), ["minimalMaxCrossfadeMs"]),
  };
  const clocks = field(body, "settings", "clocks");
  const player = field(body, "settings", "player");
  const enabled = field(player, "idlePromptEnabled");
  const idleAfter = numberIn(field(player, "idlePromptAfterMs"), 1, Number.MAX_SAFE_INTEGER);
  const pauseAfter = numberIn(field(player, "autoPauseAfterPromptMs"), 1, Number.MAX_SAFE_INTEGER);
  return {
    machine,
    afk: {
      enabled: enabled === true,
      idlePromptAfterMs: idleAfter ?? PLAYER_FALLBACK.afk.idlePromptAfterMs,
      autoPauseAfterPromptMs: pauseAfter ?? PLAYER_FALLBACK.afk.autoPauseAfterPromptMs,
    },
    idleCheckIntervalMs: numberIn(field(player, "idleCheckIntervalMs"), 1, Number.MAX_SAFE_INTEGER) ?? PLAYER_FALLBACK.idleCheckIntervalMs,
    deckPreRollMs: numberIn(field(player, "deckPreRollMs"), 0, Number.MAX_SAFE_INTEGER) ?? PLAYER_FALLBACK.deckPreRollMs,
    rateRampStepMs: numberIn(field(player, "rateRampStepMs"), 1, Number.MAX_SAFE_INTEGER) ?? PLAYER_FALLBACK.rateRampStepMs,
    clockSamples: numberIn(field(clocks, "clientClockSamples"), 1, 50) ?? PLAYER_FALLBACK.clockSamples,
    clockMaxRttMs: numberIn(field(clocks, "serverMaxRttMs"), 0, Number.MAX_SAFE_INTEGER) ?? PLAYER_FALLBACK.clockMaxRttMs,
    handoffFadeMs: numberIn(field(field(body, "settings", "tabOwnership"), "handoffFadeMs"), 0, 10_000) ?? PLAYER_FALLBACK.handoffFadeMs,
    tiers: numbersOf(field(body, "settings", "deviceTiers"), TIER_KEYS),
    healthSampleMs: numberIn(field(field(body, "settings", "deviceTiers"), "sampleIntervalMs"), 1_000, 600_000) ?? PLAYER_FALLBACK.healthSampleMs,
    requestTimeoutSeconds: numberIn(field(field(body, "settings", "station"), "requestTimeoutSeconds"), 1, Number.MAX_SAFE_INTEGER),
  };
}
