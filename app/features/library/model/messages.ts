import type { LibraryOutcome } from "./libraryApi";

type Failure = Exclude<LibraryOutcome, { kind: "ok" }>;

/** One sentence per failure (ux-spec 5.2): about what the person typed or chose, nothing about the server. */
export function editMessage(failure: Failure): string {
  switch (failure.kind) {
    case "invalid":
      return "Check the title and the cue points. The title cannot be empty or too long, and cue points must fit inside the track.";
    case "not_found":
      return "This track no longer exists.";
    case "rate_limited":
      return "Too many tries. Wait a moment and try again.";
    default:
      return "Something went wrong. Try again in a moment.";
  }
}

export function deleteMessage(failure: Failure): string {
  switch (failure.kind) {
    case "invalid":
      return "Too many tracks are selected at once. Select fewer and try again.";
    case "rate_limited":
      return "Too many tries. Wait a moment and try again.";
    default:
      return "Something went wrong. Try again in a moment.";
  }
}

export function restoreMessage(failure: Failure): string {
  switch (failure.kind) {
    case "not_found":
      return "This track no longer exists.";
    case "rate_limited":
      return "Too many tries. Wait a moment and try again.";
    default:
      return "Something went wrong. Try again in a moment.";
  }
}

export function previewMessage(failure: Failure): string {
  switch (failure.kind) {
    case "not_found":
      return "This track no longer exists.";
    case "rate_limited":
      return "Too many tries. Wait a moment and try again.";
    default:
      return "Could not play this track. Try again in a moment.";
  }
}
