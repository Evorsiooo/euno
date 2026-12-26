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
  /**
   * Most songs one request deletes for good. Each may remove two files, and Cloudflare's free plan allows 50 outside
   * requests per request: raise it only where the host allows more.
   */
  purgeBatch: int(15, 1, 45),
});
