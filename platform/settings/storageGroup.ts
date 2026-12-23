import { defineGroup, flag, int } from "./fields";

/**
 * The main storage bucket (group 17): whether new uploads may go there, its order among buckets,
 * and the size where uploads move on to the next bucket. The seed cap is the R2 free allowance
 * (10 GB-month a month, VERIFIED in Cloudflare's R2 pricing page on 2026-12-11), counted as
 * 10,000,000,000 bytes to stay on the safe side of either meaning of "GB". Uploads stop there
 * until the admin raises it.
 */
export const STORAGE_GROUP = defineGroup("storage", "admin", {
  primaryEnabled: flag(true),
  primaryPriority: int(0, 0, 1_000),
  primarySoftCapBytes: int(10_000_000_000, 0, Number.MAX_SAFE_INTEGER),
  /** The Admin Overview says storage is nearly full once every open storage is this full. */
  warnAtPercent: int(90, 1, 100),
  /** How many storages can be added from the Storage page. */
  maxAddedTargets: int(5, 0, 50),
});
