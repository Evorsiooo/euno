import { defineGroup, flag, int } from "./fields";

/**
 * Studio defaults (ux-spec 6.6): how long a DJ who drops may take to come back, what counts as dead air and how many
 * jingle pads there are. UNVALIDATED starting values.
 */
export const STUDIO_DEFAULTS_GROUP = defineGroup("studioDefaults", "public", {
  disconnectGraceSeconds: int(30, 0, 600),
  deadAirEnabled: flag(true),
  deadAirSeconds: int(8, 2, 300),
  deadAirLevelDb: int(-50, -90, -10),
  padCount: int(8, 0, 32),
});
