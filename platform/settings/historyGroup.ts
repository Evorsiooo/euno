import { defineGroup, int } from "./fields";

/**
 * The play history: how long entries are kept and how many one page shows. UNVALIDATED starting values. Old entries
 * are removed when new ones are written, so there is no separate job to run. `publicRecentCount` is how many of the
 * latest tracks the public Home shows.
 */
export const HISTORY_GROUP = defineGroup("history", "admin", {
  retentionDays: int(365, 1, 3_650),
  listPageSize: int(50, 1, 500),
  publicRecentCount: int(5, 1, 50),
});
