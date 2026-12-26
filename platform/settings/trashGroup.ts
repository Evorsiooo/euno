import { defineGroup, flag, int } from "./fields";

/**
 * The song trash (ux-spec 5.2): a deleted song waits here before its audio is removed for good. Starting values, not
 * product rules.
 */
export const TRASH_GROUP = defineGroup("trash", "admin", {
  /** Days a song stays before it is deleted for good. 0 keeps it until someone deletes it by hand. */
  keepDays: int(30, 0, 3_650),
  /** When no storage can take a new song, delete the longest-trashed songs to make room. */
  freeSpaceWhenFull: flag(true),
  /** Most songs one clean-up or one upload deletes for good, so one request stays small. */
  purgeBatch: int(20, 1, 45),
});
