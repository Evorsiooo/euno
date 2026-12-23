import type { Permission } from "../../platform/contracts";

/** What an AI app can be allowed to do (ADR 0004, decision 4), in the words the person reads. */
export const SCOPES = ["radio:read", "library:write", "schedule:write", "studio:control", "admin:danger"] as const satisfies readonly Permission[];

export const SCOPE_LABELS: Readonly<Record<(typeof SCOPES)[number], string>> = {
  "radio:read": "See what is playing, the schedule and the history",
  "library:write": "Change the Library and playlists",
  "schedule:write": "Change the schedule",
  "studio:control": "Put songs on air",
  "admin:danger": "Manage people and station settings",
};
