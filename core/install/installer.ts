import { isNewer } from "../updates/semver";
import type { InstallJob, InstallReason } from "./job";
import type { CheckedModule } from "./moduleFiles";

/** Updates and module installs from Admin. One at a time. */
export interface Installer {
  /** `github`: through a change in the station's repository. `server`: this server builds itself. */
  readonly kind: "github" | "server";
  /** Whether an install could start now: a problem with the set-up is found before anything is changed. */
  check(): Promise<"ok" | InstallReason>;
  job(): Promise<InstallJob | null>;
  startUpdate(input: { readonly version: string; readonly repository: string }): Promise<InstallJob | "busy">;
  startModule(module: CheckedModule): Promise<InstallJob | "busy">;
  /**
   * Does the next small piece of work. The host asks again and again on its own timer (`Later`), and so does the open
   * screen: an install carries on with the page closed.
   */
  step(): Promise<InstallJob | null>;
  /** Stops an unfinished install, or clears a finished one from the screen. */
  cancel(): Promise<void>;
}

/** The host's way of running something again with no page open. */
export interface Later {
  /** Run the task in this many seconds. Asking again replaces the earlier time. */
  in(seconds: number): Promise<void>;
  /** What to run. It answers in how many seconds to run once more, or null when there is nothing left to do. */
  runs(task: () => Promise<number | null>): void;
}

/**
 * The build holds what the install was for: that version, or a newer one (the copy may have moved on since, by hand or
 * by a later deploy).
 */
export function isLive(running: RunningBuild, job: InstallJob): boolean {
  const version = job.kind === "update" ? running.version : running.modules.get(job.target);
  const wanted = job.kind === "update" ? job.target : job.targetVersion;
  if (version === undefined) return false;
  return wanted === null || version === wanted || isNewer(version, wanted);
}

/** The module versions this build holds, to see that an install is live. */
export interface RunningBuild {
  readonly version: string;
  readonly modules: ReadonlyMap<string, string>;
}
