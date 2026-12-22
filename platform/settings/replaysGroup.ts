import { defineGroup, flag, int } from "./fields";

/**
 * Replays of live shows: whether shows are noted, how many tracks one keeps, and the size of one page and of the words
 * a DJ writes. UNVALIDATED starting values.
 */
export const REPLAYS_GROUP = defineGroup("replays", "admin", {
  recordShows: flag(true),
  maxTracks: int(500, 1, 2_000),
  listPageSize: int(20, 1, 200),
  maxTitleLength: int(120, 1, 500),
  maxDescriptionLength: int(2_000, 0, 10_000),
});
