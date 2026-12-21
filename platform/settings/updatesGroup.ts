import { defineGroup, flag, int, text } from "./fields";

const REPOSITORY = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;

/**
 * The Admin update notice (ux-spec 6.11, ADR 0004 decision 7). Admin only. Turning `checkEnabled` off makes zero outbound calls.
 * `repository` is where releases are read from, so a fork can point to its own. The times are UNVALIDATED starting values.
 */
export const UPDATES_GROUP = defineGroup(
  "updates",
  "admin",
  {
    checkEnabled: flag(true),
    /** "owner/name" of the repository whose releases are checked. */
    repository: text("Evorsiooo/euno", 3, 201),
    /** How long a successful answer is reused, in seconds (seed 6 hours). */
    cacheSeconds: int(21_600, 60, 604_800),
    /** How long a failed check is remembered before trying again, in seconds (seed 10 minutes). */
    failureCacheSeconds: int(600, 30, 86_400),
    /** How long one check may take, in ms. */
    timeoutMs: int(5_000, 100, 30_000),
    /** Longest release notes kept, in characters. */
    maxNotesLength: int(4_000, 100, 20_000),
  },
  (v) => REPOSITORY.test(v.repository),
);
