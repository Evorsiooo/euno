import { defineGroup, int } from "./fields";
import { choice } from "./fieldsMore";

/** Backups (ADR 0002). Starting values, not product rules. */
export const BACKUPS_GROUP = defineGroup("backups", "admin", {
  /** Hours between backups made by themselves. 0 makes none. */
  everyHours: int(24, 0, 720),
  /** Finished backups kept; older ones are removed. */
  keep: int(7, 1, 365),
  /** Backups made just before a restore that are kept, apart from `keep`. */
  safetyKeep: int(3, 1, 50),
  /** Larger files are left out: each passes through memory whole (128 MB on Cloudflare). */
  maxFileMb: int(100, 1, 2_000),
  /** Seconds one file may take to reach the backup storage. Reading it uses `server.storageRequestTimeoutMs`. */
  fileSeconds: int(25, 5, 600),
  /** `full` copies every file; `light` leaves song audio in the storages it is already in. */
  preset: choice<"light" | "full">("light", ["light", "full"]),
  /** How much one step does: most outside requests (and pieces of work). Cloudflare's free plan allows 50 in one request. */
  requestsPerStep: int(30, 6, 5_000),
  /** Database rows or files listed in one piece of a backup. */
  rowsPerPiece: int(200, 10, 500),
  /** While something is under way, a visit moves it on at most this often. */
  visitSeconds: int(20, 1, 3_600),
  /** A step that has not finished in this time may be taken over. */
  stepSeconds: int(60, 10, 90),
  /** Steps that may fail in a row before the work is given up. */
  attempts: int(5, 1, 100),
});
