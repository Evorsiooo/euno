import { field } from "../../../entities/session/json";
import { requestLimit } from "../../../entities/session/requestLimit";
import { sessionFetch } from "../../../entities/session/sessionFetch";
import { currentStation } from "../../../entities/station/station";
import type { AlbumLookup } from "./browserPrepare";

/** The catalog takes one request a second; a little more is left between them. */
const GAP_MS = 1_100;

/** Lookups one after another, never closer than the catalog allows, and only while the admin has it on. */
export function albumLookup(enabled: () => boolean, wait: (ms: number) => Promise<unknown> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))): AlbumLookup {
  let queue: Promise<unknown> = Promise.resolve();
  return (title, artist, signal) => {
    if (!enabled()) return Promise.resolve(null);
    const asked = queue.then(async () => {
      if (signal.aborted) return null;
      const limit = requestLimit(signal, currentStation().requestTimeoutSeconds);
      try {
        const response = await sessionFetch("/api/admin/library/lookup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title, artist }), credentials: "same-origin", signal: limit.signal });
        const album = response.ok ? field(await response.json().catch(() => null), "album") : null;
        return typeof album === "string" ? album : null;
      } catch {
        return null;
      } finally {
        limit.done();
      }
    });
    queue = asked.then(() => wait(GAP_MS));
    return asked;
  };
}
