import { defineGroup, flag, int } from "./fields";

/**
 * Studio defaults (ux-spec 6.6): what counts as dead air, how many jingle pads there are, and Audio check's level range. The page's other value,
 * the time a DJ who drops has to come back, is the studio lease lifetime (`studioLease.defaultTtlSeconds`).
 * UNVALIDATED starting values.
 */
export const STUDIO_DEFAULTS_GROUP = defineGroup("studioDefaults", "public", {
  deadAirEnabled: flag(true),
  deadAirSeconds: int(8, 2, 300),
  deadAirLevelDb: int(-50, -90, -10),
  padCount: int(8, 0, 32),
  /** Audio check calls the input too low when its loudest moments stay under this, and too high when they pass the next. */
  micLowDb: int(-35, -90, -10),
  micHighDb: int(-6, -30, 0),
  /** Speech is evened out before it goes on air: a compressor, whose gain back up the browser adds itself. Music and line-in are left alone. */
  levellerEnabled: flag(true),
  levellerThresholdDb: int(-24, -60, 0),
  levellerKneeDb: int(12, 0, 40),
  levellerRatio: int(4, 1, 20),
  levellerAttackMs: int(5, 0, 1_000),
  levellerReleaseMs: int(180, 0, 1_000),
  /** Listeners' music gives way to the live voice and jingle pads: how far, at what levels and how fast. */
  duckingEnabled: flag(true),
  duckMusicPercent: int(25, 0, 100),
  duckOpenDb: int(-45, -90, -10),
  duckCloseDb: int(-55, -90, -10),
  duckAttackMs: int(60, 0, 5_000),
  duckHoldMs: int(800, 0, 10_000),
  duckReleaseMs: int(500, 0, 10_000),
});
