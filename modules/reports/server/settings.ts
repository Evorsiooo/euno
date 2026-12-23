import { defineGroup, int, rate } from "../../../platform/settings/fields";

/** Every number the admin may change. The values here are only where a new install starts. */
export const reportsSettings = defineGroup("module-reports", "admin", {
  /** Longest note a listener can write. */
  noteMaxLength: int(500, 50, 2_000),
  /** Reports and mutes older than this are removed when the next report arrives. */
  keepDays: int(90, 1, 730),
  /** Most reports kept. Past it the oldest dealt-with ones go first. */
  maxKept: int(500, 10, 5_000),
  /** Reports shown on one page of the list. */
  pageSize: int(50, 10, 200),
  send: rate(3, 600),
  read: rate(60, 60),
  write: rate(60, 60),
});
