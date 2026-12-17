/** The words shown for a file that did not go through. They say what to do, never how the server works (ADR 0004, decision 6). */
const START_REASONS: Readonly<Record<string, string>> = {
  too_big: "This file is too big.",
  storage_full: "Storage is full. Free space or add storage in Settings.",
  busy: "Uploads are paused for now. Try again later.",
  invalid: "This file could not be used.",
  duplicate: "This file was added twice in one go.",
  unavailable: "Could not start this upload. Try again.",
};

const FINISH_REASONS: Readonly<Record<string, string>> = {
  not_found: "Could not finish this upload. Try again.",
  invalid: "The track details were not accepted.",
  missing: "The file did not arrive. Try again.",
  size: "File type not supported.",
  format: "File type not supported.",
  retry: "Could not finish this upload. Try again.",
};

export const MESSAGES = {
  alreadyStored: "Already in the Library.",
  cancelled: "Cancelled.",
  prepareFailed: "File type not supported.",
  uploadFailed: "The upload did not finish. Try again.",
  requestFailed: "Could not reach the station. Try again.",
} as const;

export const startReason = (reason: string): string => START_REASONS[reason] ?? "Could not start this upload. Try again.";
export const finishReason = (reason: string): string => FINISH_REASONS[reason] ?? "Could not finish this upload. Try again.";

/** The word shown for each step of a file in the panel. */
export const STATUS_LABEL = {
  waiting: "Waiting",
  preparing: "Preparing",
  uploading: "Uploading",
  finishing: "Finishing",
  done: "Done",
  failed: "Failed",
} as const;
