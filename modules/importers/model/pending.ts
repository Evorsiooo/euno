import type { Pending } from "./tracks";

const KEY = "euno.importers.pending";

/** Kept in this browser. Where it may not be written, only this run remembers. */
export function pendingDetails(): Pending {
  let waiting = new Set<string>();
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (Array.isArray(kept)) waiting = new Set(kept.filter((id): id is string => typeof id === "string"));
  } catch {
    // Unreadable: start empty.
  }
  return {
    has: (id) => waiting.has(id),
    set: (id, on) => {
      if (on) waiting.add(id);
      else waiting.delete(id);
      try {
        localStorage.setItem(KEY, JSON.stringify([...waiting]));
      } catch {
        // Full or blocked storage.
      }
    },
  };
}
