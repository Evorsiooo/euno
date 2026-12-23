import { defineGroup, int } from "./fields";

/**
 * The Auto-DJ advance (Phase 4 step 3): how far ahead the timeline is filled and how much it reads to pick a track.
 * UNVALIDATED starting values. It adds tracks when the last one on the timeline starts less than `refillSeconds` from
 * now, and then fills up to `lookaheadSeconds`, so the database is written once in a while and not on every request.
 */
export const AUTO_DJ_GROUP = defineGroup(
  "autoDj",
  "admin",
  {
    refillSeconds: int(300, 30, 3_600),
    lookaheadSeconds: int(900, 60, 7_200),
    maxNewItems: int(20, 1, 100),
    /** After one refill, others wait this long unless the timeline has run out. 0 lets every request refill. */
    refillGapSeconds: int(10, 0, 300),
    /** Most tracks read from the database to choose from, shared between the playlists. */
    maxCandidates: int(600, 20, 5_000),
    /** Most past plays remembered for repeat avoidance. */
    historyLimit: int(400, 10, 2_000),
  },
  (v) => v.refillSeconds <= v.lookaheadSeconds,
);
