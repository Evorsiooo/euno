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
  /** Does the next small piece of work. The open screen asks again and again; nothing runs on a timer. */
  step(): Promise<InstallJob | null>;
  /** Stops an unfinished install, or clears a finished one from the screen. */
  cancel(): Promise<void>;
}

/** The module versions this build holds, to see that an install is live. */
export interface RunningBuild {
  readonly version: string;
  readonly modules: ReadonlyMap<string, string>;
}
