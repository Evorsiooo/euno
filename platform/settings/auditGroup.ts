import { defineGroup, int } from "./fields";

/**
 * The audit log (group 18): how long entries are kept and how many one page of the viewer holds. UNVALIDATED starting
 * values. Entries past retention are removed when the next entry is written, so there is no separate job to run.
 */
export const AUDIT_GROUP = defineGroup("audit", "admin", {
  retentionDays: int(180, 1, 3_650),
  listPageSize: int(50, 1, 500),
});
