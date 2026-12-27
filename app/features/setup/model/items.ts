import { field } from "../../../entities/session/json";

/**
 * The steps of the first-run checklist the screen can show, by the id the server uses. A later step of Phase 4 adds
 * its line here and its check to `worker/routes/setup.ts`. An id the screen does not know is left out.
 */
export const SETUP_STEPS: Readonly<Record<string, { readonly label: string; readonly hint: string; readonly path: string }>> = {
  admin: { label: "Create the admin account", hint: "Done when the first admin signs in.", path: "/admin/users" },
  branding: { label: "Name your station", hint: "The name, tagline and time zone.", path: "/admin/settings/station" },
  storage: { label: "Set up storage", hint: "Where your music files are kept.", path: "/admin/settings/storage" },
  limits: { label: "Choose your limits", hint: "Tick the free plans you use, so you are warned in time.", path: "/admin/settings/limits" },
  tracks: { label: "Upload tracks", hint: "They are prepared in your browser as they upload.", path: "/admin/library" },
  fallback: { label: "Set a fallback playlist", hint: "It plays whenever nothing else would. It needs at least one track.", path: "/admin/playlists" },
  broadcast: { label: "Test broadcast", hint: "Go live for a minute. Listeners will hear you. To talk, set up a voice service under Settings, Voice.", path: "/studio" },
};

export type SetupItem = { readonly id: string; readonly done: boolean | null; readonly label: string; readonly hint: string; readonly path: string };

/** Reads the answer. Null when it does not have the expected shape. Exported for tests. */
export function setupItemsFromAnswer(body: unknown): readonly SetupItem[] | null {
  const items = field(body, "items");
  if (!Array.isArray(items)) return null;
  const out: SetupItem[] = [];
  for (const item of items as unknown[]) {
    const id = field(item, "id");
    const done = field(item, "done");
    if (typeof id !== "string" || (typeof done !== "boolean" && done !== null)) return null;
    const step = SETUP_STEPS[id];
    if (step !== undefined) out.push({ id, done, ...step });
  }
  // An empty list (nothing the screen knows) must not read as "all done".
  return out.length === 0 ? null : out;
}

/** The first step known not to be done, or null when there is none. */
export function nextStepId(items: readonly SetupItem[]): string | null {
  return items.find((item) => item.done === false)?.id ?? null;
}
