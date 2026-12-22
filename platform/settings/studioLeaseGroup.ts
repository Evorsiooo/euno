import { defineGroup, int } from "./fields";

/** Studio lease lifetime (group 6). */
export const STUDIO_LEASE_GROUP = defineGroup(
  "studioLease",
  "admin",
  {
    minTtlSeconds: int(5, 1, 3_600),
    maxTtlSeconds: int(300, 1, 3_600),
    /** Used when a request names no lifetime. UNVALIDATED starting value. */
    defaultTtlSeconds: int(30, 1, 3_600),
  },
  (v) => v.minTtlSeconds <= v.defaultTtlSeconds && v.defaultTtlSeconds <= v.maxTtlSeconds,
);
