import { field } from "../session/json";

/** How far and how fast the music gives way to the live voice. */
export type DuckSettings = {
  readonly enabled: boolean;
  /** The music's level under the voice, as a percentage of its own. */
  readonly musicPercent: number;
  readonly openDb: number;
  readonly closeDb: number;
  readonly attackMs: number;
  readonly holdMs: number;
  readonly releaseMs: number;
};

/** The server's starting values, used until the public settings answer. */
export const DUCK_FALLBACK: DuckSettings = { enabled: true, musicPercent: 25, openDb: -45, closeDb: -55, attackMs: 60, holdMs: 800, releaseMs: 500 };

export function duckSettingsFromAnswer(body: unknown): DuckSettings {
  const group = field(body, "settings", "studioDefaults");
  const numberAt = (name: string, fallback: number): number => {
    const value = field(group, name);
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
  };
  return {
    enabled: field(group, "duckingEnabled") !== false,
    musicPercent: Math.min(100, Math.max(0, numberAt("duckMusicPercent", DUCK_FALLBACK.musicPercent))),
    openDb: numberAt("duckOpenDb", DUCK_FALLBACK.openDb),
    closeDb: numberAt("duckCloseDb", DUCK_FALLBACK.closeDb),
    attackMs: Math.max(0, numberAt("duckAttackMs", DUCK_FALLBACK.attackMs)),
    holdMs: Math.max(0, numberAt("duckHoldMs", DUCK_FALLBACK.holdMs)),
    releaseMs: Math.max(0, numberAt("duckReleaseMs", DUCK_FALLBACK.releaseMs)),
  };
}
