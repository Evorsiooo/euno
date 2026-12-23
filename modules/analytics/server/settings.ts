import { defineGroup, int, rate } from "../../../platform/settings/fields";

export const analyticsSettings = defineGroup("module-analytics", "admin", {
  /** How often each playing device says it is listening. Shorter is more precise and uses more requests and writes. */
  beatSeconds: int(300, 30, 3_600),
  /** How often the open Listeners page reads "Listening now" again. */
  refreshSeconds: int(60, 10, 3_600),
  /** How long the counts are kept. Play reports cannot reach further back than this. */
  keepDays: int(90, 1, 1_100),
  /** Per network address: several listeners can share one. */
  beat: rate(60, 300),
  read: rate(120, 60),
});
