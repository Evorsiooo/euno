/** What an install says about itself, in plain words. */
import type { InstallReason, InstallStage } from "../../../core/install/job";

export type InstallerKind = "github" | "server";

/** The stages each kind of installer goes through, in order. */
export const STAGES: Readonly<Record<InstallerKind, readonly InstallStage[]>> = {
  github: ["preparing", "copying", "checking", "merging", "building"],
  server: ["preparing", "installing", "checking", "building"],
};

export function stageName(stage: InstallStage, kind: InstallerKind): string {
  const names: Partial<Record<InstallStage, string>> = {
    preparing: "Reading your station's files",
    copying: "Copying the new files",
    installing: "Installing packages",
    checking: kind === "github" ? "Checking that it builds (a few minutes)" : "Checking that it builds",
    merging: "Adding it to your repository",
    building: kind === "github" ? "Your host is building the site" : "Restarting",
  };
  return names[stage] ?? "Done";
}

const REASONS: Readonly<Record<InstallReason, string>> = {
  setup: "Installing is not set up yet.",
  refused: "GitHub did not accept the key. Make a new one for your station's repository, with the four permissions listed, and save it.",
  unavailable: "It did not answer. Try again in a few minutes.",
  no_base: "There is no published release to compare your copy with, so update it by hand this time.",
  clash: "You and the new release changed the same files, so nothing was changed. These need doing by hand:",
  no_check_file: "Your copy does not have the Station check yet. Update it by hand once, and this works from then on.",
  no_check: "No check ran, so nothing was changed. Turn on Actions in your repository (Settings, Actions, General), then start again.",
  check_failed: "It did not build, so your site was not changed.",
  check_slow: "The check is taking too long, so nothing was changed.",
  moved: "Your repository changed during the check, so nothing was changed. Start again.",
  not_started: "The new version did not start, so the old one was put back.",
  interrupted: "The server stopped before the install was finished. Check the version on the Updates page, then start again if needed.",
};

export const reasonText = (reason: InstallReason | null): string => (reason === null ? REASONS.unavailable : REASONS[reason]);
