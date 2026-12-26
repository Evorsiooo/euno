import { defineGroup, flag, int } from "./fields";

/**
 * Storage (group 17). The `primary*` values are for the files a server keeps on its own disk: whether new uploads may
 * go there, its order among storages, and the size where uploads move on. Storages added on the Storage page hold
 * their own. The seed cap is 10,000,000,000 bytes, until the admin raises it.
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
