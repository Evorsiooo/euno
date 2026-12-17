import type { AfkGuardConfig, PlaybackMachineConfig } from "../../../../core";
import { field } from "../../../entities/session/json";

/** What the player reads from the public settings answer (`GET /api/station-settings`). */
export type PlayerSettings = {
  readonly machine: PlaybackMachineConfig;
  readonly afk: AfkGuardConfig;
  readonly idleCheckIntervalMs: number;
  readonly deckPreRollMs: number;
  readonly rateRampStepMs: number;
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
] as const;

/** Reads the public settings answer. A missing or wrongly typed value keeps its fallback. Exported for tests. */
export function playerSettingsFromAnswer(body: unknown): PlayerSettings {
  const playback = field(body, "settings", "playback");
  const machine: Record<string, number> = {};
  for (const key of MACHINE_KEYS) {
    const value = numberIn(field(playback, key), 0, Number.MAX_SAFE_INTEGER);
    if (value !== undefined) machine[key] = value;
  }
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
    requestTimeoutSeconds: numberIn(field(field(body, "settings", "station"), "requestTimeoutSeconds"), 1, Number.MAX_SAFE_INTEGER),
  };
}
