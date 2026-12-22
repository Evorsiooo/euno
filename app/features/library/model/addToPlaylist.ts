import { field } from "../../../entities/session/json";
import { send, type Reply } from "./libraryApi";

export type PlaylistChoice = { readonly id: string; readonly name: string };

export type Choices = { readonly playlists: readonly PlaylistChoice[]; readonly perRequest: number };

/** The playlists to choose from, and how many tracks one request may add. Null when the answer is not as expected. */
export function choicesFromAnswer(body: unknown): Choices | null {
  const rows = field(body, "playlists");
  const perRequest = field(body, "limits", "maxTracksPerChange");
  if (!Array.isArray(rows) || typeof perRequest !== "number" || perRequest < 1) return null;
  const playlists = (rows as unknown[]).flatMap((row) => {
    const id = field(row, "id");
    const name = field(row, "name");
    return typeof id === "string" && typeof name === "string" ? [{ id, name }] : [];
  });
  return { playlists, perRequest };
}

export type AddResult = { readonly ok: boolean; readonly text: string };

function failure(reply: Reply | null, added: number): AddResult {
  const why =
    reply?.status === 429
      ? "Too many tries. Wait a moment and try again."
      : field(reply?.body, "error", "code") === "LIMIT_REACHED"
        ? "That playlist is full."
        : "Something went wrong. Try again in a moment.";
  return { ok: false, text: added === 0 ? why : `Added ${added} before it stopped. ${why}` };
}

const tracks = (count: number) => (count === 1 ? "1 track" : `${count} tracks`);

/** Adds the tracks in the given order, a request's worth at a time, and says what happened. */
export async function addToPlaylist(playlist: PlaylistChoice, trackIds: readonly string[], perRequest: number, signal: AbortSignal): Promise<AddResult> {
  let added = 0;
  for (let from = 0; from < trackIds.length; from += perRequest) {
    const reply = await send("POST", "/api/admin/playlists/tracks/add", { id: playlist.id, trackIds: trackIds.slice(from, from + perRequest) }, signal);
    const count = reply?.status === 200 ? field(reply.body, "added") : undefined;
    if (typeof count !== "number") return failure(reply, added);
    added += count;
  }
  if (added === 0) return { ok: true, text: `Already in "${playlist.name}".` };
  return { ok: true, text: `Added ${tracks(added)} to "${playlist.name}".` };
}
