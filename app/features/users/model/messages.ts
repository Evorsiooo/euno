import type { AccountRulesView } from "../../../entities/session/rules";
import type { UserOutcome } from "./usersApi";

type Failure = Exclude<UserOutcome, { kind: "ok" }>;

const GENERIC: Record<"rate_limited" | "unavailable", string> = {
  rate_limited: "Too many tries. Wait a moment and try again.",
  unavailable: "Something went wrong. Try again in a moment.",
};

/** One sentence per failure for each action (ux-spec 5.5). They name the person's input or the rule, and nothing about the server. */
export function createMessage(failure: Failure, rules: AccountRulesView | null): string {
  switch (failure.kind) {
    case "taken":
      return "Could not create this user. Try a different username.";
    case "invalid":
      return rules === null
        ? "Check the username and password. The username may use letters, numbers, dots, dashes and underscores, and the password may be too short."
        : `Check the username and password. The username needs ${rules.usernameMinLength} to ${rules.usernameMaxLength} characters: letters, numbers, dots, dashes and underscores. The password needs at least ${rules.passwordMinLength} characters.`;
    case "rate_limited":
    case "unavailable":
      return GENERIC[failure.kind];
    default:
      return GENERIC.unavailable;
  }
}

/** For changing a role, issuing a reset code and deleting. */
export function changeMessage(failure: Failure): string {
  switch (failure.kind) {
    case "last_admin":
      return "There must be at least one admin.";
    case "self":
      return "You cannot change your own account here.";
    case "not_found":
      return "This account no longer exists.";
    case "rate_limited":
      return GENERIC.rate_limited;
    default:
      return GENERIC.unavailable;
  }
}
