import type { AuthOutcome } from "./authRequest";

export type AuthScreen = "sign-in" | "reset" | "setup" | "sso";

type Failure = Exclude<AuthOutcome, { kind: "ok" }>;

/**
 * The one sentence shown for each failure on each screen (ux-spec 3.6). They are specific about what the person typed
 * and say nothing about accounts or the server: an unknown user and a wrong password read the same.
 */
const MESSAGES: Record<AuthScreen, Record<Failure["kind"], string>> = {
  "sign-in": {
    refused: "Sign-in failed. Check your details and try again.",
    invalid: "Sign-in failed. Check your details and try again.",
    rate_limited: "Too many tries. Wait a moment and try again.",
    unavailable: "Something went wrong. Try again in a moment.",
  },
  sso: {
    refused: "Sign-in failed. Start again from the site that sent you here.",
    invalid: "Sign-in failed. Start again from the site that sent you here.",
    rate_limited: "Too many tries. Wait a moment and try again.",
    unavailable: "Something went wrong. Try again in a moment.",
  },
  reset: {
    refused: "That code did not work. Ask an admin for a new one.",
    invalid: "Check the new password. It may be too short.",
    rate_limited: "Too many tries. Wait a moment and try again.",
    unavailable: "Something went wrong. Try again in a moment.",
  },
  setup: {
    refused: "Setup could not be completed. Check the code and try again.",
    invalid: "Check the username and password. The username may use letters, numbers, dots, dashes and underscores, and the password may be too short.",
    rate_limited: "Too many tries. Wait a moment and try again.",
    unavailable: "Something went wrong. Try again in a moment.",
  },
};

export function failureMessage(screen: AuthScreen, failure: Failure): string {
  const message = MESSAGES[screen][failure.kind];
  return failure.kind === "unavailable" && failure.ref !== undefined ? `${message} Reference: ${failure.ref}.` : message;
}
