import { defineGroup, int } from "../../../platform/settings/fields";

export const adaptiveSettings = defineGroup("module-adaptive-autodj", "admin", {
  /** How much likes count. At 100 a song everyone likes is picked about twice as often; 0 ignores votes. */
  likesPercent: int(50, 0, 100),
  /** How much more likes count in the busiest hours; 100 doubles them, 0 treats every hour alike. */
  busyHourBoostPercent: int(50, 0, 200),
  /** How many past days are looked at to tell whether this hour is usually busy. */
  busyHourDays: int(7, 1, 28),
  /** A song's score is read as if this many even votes came first. */
  votesBeforeTrusted: int(5, 0, 1_000),
});
