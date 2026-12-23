import { field } from "../../../entities/session/json";
import type { TrackInfo } from "./runtime";

/** The text listeners may see for each track of one timeline answer. Exported for tests. */
export function tracksFromAnswer(body: unknown): ReadonlyMap<string, TrackInfo> {
  const out = new Map<string, TrackInfo>();
  const tracks = field(body, "tracks");
  if (typeof tracks !== "object" || tracks === null) return out;
  for (const [id, value] of Object.entries(tracks)) {
    const title = field(value, "title");
    if (typeof title !== "string" || title.trim() === "") continue;
    const artist = field(value, "artist");
    const album = field(value, "album");
    const coverUrl = field(value, "coverUrl");
    out.set(id, { title, artist: typeof artist === "string" ? artist : "", album: typeof album === "string" ? album : "", coverUrl: typeof coverUrl === "string" ? coverUrl : null });
  }
  return out;
}
