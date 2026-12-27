/** One update or module install, as it is stored and as the Admin screen shows it. */

export type InstallStage = "preparing" | "copying" | "installing" | "checking" | "merging" | "building" | "done" | "failed";

/** Why an install stopped. The screen has the words; no detail from outside is passed on. */
export type InstallReason =
  | "setup"
  | "refused"
  | "unavailable"
  | "no_base"
  | "clash"
  | "no_check_file"
  | "no_check"
  | "check_failed"
  | "check_slow"
  | "moved"
  | "not_started"
  | "interrupted";

export interface InstallJob {
  readonly kind: "update" | "module";
  /** The new version, or the module's id. */
  readonly target: string;
  /** A module's version, to see when it is live. */
  readonly targetVersion: string | null;
  readonly stage: InstallStage;
  /** Files copied so far, and how many there are (both 0 outside the copying stage). */
  readonly done: number;
  readonly total: number;
  readonly reason: InstallReason | null;
  /** The files that clash, when that stopped it. */
  readonly files: readonly string[];
  /** The change on GitHub, when there is one. */
  readonly link: string | null;
  readonly startedAtUtcMs: number;
  readonly changedAtUtcMs: number;
}

export const FINISHED: ReadonlySet<InstallStage> = new Set<InstallStage>(["done", "failed"]);

export function newJob(kind: InstallJob["kind"], target: string, targetVersion: string | null, now: number): InstallJob {
  return { kind, target, targetVersion, stage: "preparing", done: 0, total: 0, reason: null, files: [], link: null, startedAtUtcMs: now, changedAtUtcMs: now };
}
