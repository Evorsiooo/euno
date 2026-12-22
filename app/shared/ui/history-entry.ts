/**
 * The app numbers its own history entries, so a Back or Forward that has to be undone (unsaved typing) can be undone
 * exactly, without adding entries. Every new entry goes through `pushEntry`.
 */
export function entryIndex(): number | null {
  const at: unknown = (window.history.state as { eunoAt?: unknown } | null)?.eunoAt;
  return typeof at === "number" ? at : null;
}

export function pushEntry(path: string, state: Readonly<Record<string, unknown>> = {}): void {
  window.history.pushState({ ...state, eunoAt: (entryIndex() ?? 0) + 1 }, "", path);
}

if (typeof window !== "undefined" && entryIndex() === null) window.history.replaceState({ eunoAt: 0 }, "");
