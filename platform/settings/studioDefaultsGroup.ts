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
});
