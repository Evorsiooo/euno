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
    /** How long a failed check is remembered before trying again, in seconds (seed 1 minute). */
    failureCacheSeconds: int(60, 30, 86_400),
    /** How long one check may take, in ms. */
    timeoutMs: int(5_000, 100, 30_000),
    /** Longest release notes kept, in characters. */
    maxNotesLength: int(4_000, 100, 20_000),
    /** How often an install is moved along, by the server and by an open page, in seconds. */
    installPollSeconds: int(5, 2, 60),
    /** How long to wait for the checks of a change to start, in seconds. */
    checkStartSeconds: int(300, 30, 3_600),
    /** How long the checks may take before the install gives up, in seconds. */
    checkTimeoutSeconds: int(1_800, 120, 86_400),
    /** Files copied to the repository in one step. A free Cloudflare plan allows 50 outside calls in one request. */
    filesPerStep: int(10, 1, 20),
    /** Most files an uploaded module may hold. */
    moduleMaxFiles: int(200, 1, 500),
    /** Largest uploaded module, in bytes. An install is kept in one database row, so it cannot be much larger. */
    moduleMaxBytes: int(786_432, 10_000, 1_048_576),
  },
  (v) => REPOSITORY.test(v.repository),
);
