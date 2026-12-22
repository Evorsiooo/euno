import { baseName, matchEntries, parsePlaylistFile, playlistNameOf, type AddedFile } from "../../../../core";

/** What the Add tracks panel needs to bring a playlist file in once its audio files are in the Library (ux-spec 5.2). */
export type ImportLimits = {
  /** Biggest playlist file, in bytes (admin setting `library.maxImportFileBytes`). */
  readonly maxFileBytes: number;
  /** Most entries one file may bring (`library.maxImportEntries`). */
  readonly maxEntries: number;
  /** Most tracks one add request may carry (`playlists.maxTracksPerChange`). */
  readonly maxTracksPerChange: number;
  /** Longest playlist name (`playlists.maxNameLength`); a longer file name is cut to it. */
  readonly maxNameLength: number;
};

export type ImportSend = (path: string, body: unknown) => Promise<{ readonly status: number; readonly body: unknown } | null>;

export type ImportReport = {
  readonly playlistName: string;
  /** "done": the playlist exists and holds `added` tracks. "nothing": no entry matched a file, so no playlist was made. "failed": the server refused or could not be reached. */
  readonly result: "done" | "nothing" | "failed";
  readonly added: number;
  /** File names the playlist lists that were not among the added files. */
  readonly missing: readonly string[];
  /** Entries that matched a file added with the playlist, but that file is not a new track (already in the Library, or it failed). */
  readonly unavailable?: readonly string[];
  readonly repeats: number;
  /** Lines that were web addresses or had no name. */
  readonly skipped: number;
  /** The file had more entries than the limit. */
  readonly truncated: boolean;
  /** The playlist that was made, once there is one. */
  readonly playlistId?: string;
};

/**
 * The text of a playlist file. UTF-16 is known by its byte order mark; otherwise UTF-8, and where the bytes are not valid
 * UTF-8 the older Windows encoding many players wrote `.m3u` files in.
 */
export function decodePlaylist(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Reads a playlist file as text. Null when it is bigger than the limit (it is not read at all then) or cannot be read. */
export async function readPlaylistText(file: Pick<File, "size" | "arrayBuffer">, maxBytes: number): Promise<string | null> {
  if (file.size > maxBytes) return null;
  try {
    return decodePlaylist(new Uint8Array(await file.arrayBuffer()));
  } catch {
    return null;
  }
}

/** Runs one request; a request that throws counts as no answer. */
async function safely(run: () => ReturnType<ImportSend>): ReturnType<ImportSend> {
  try {
    return await run();
  } catch {
    return null;
  }
}

function idOf(body: unknown): string | null {
  const id = typeof body === "object" && body !== null ? (body as { id?: unknown }).id : undefined;
  return typeof id === "string" ? id : null;
}

/**
 * Makes one playlist from a playlist file: reads it, matches its entries to the files added with it, creates the playlist
 * ("General rotation", on, named after the file) and adds the matched tracks in order, a request's worth at a time.
 * Entries with no matching file are listed in the report, never guessed. If nothing matches, no playlist is made.
 * Never throws.
 */
export async function importPlaylist(input: { readonly fileName: string; readonly text: string; readonly added: readonly AddedFile[]; readonly unavailable?: readonly string[]; readonly limits: ImportLimits; readonly send: ImportSend }): Promise<ImportReport> {
  const { fileName, text, added, limits, send } = input;
  const parsed = parsePlaylistFile(text, limits.maxEntries);
  const match = matchEntries(parsed.entries, added);
  const playlistName = (playlistNameOf(fileName) || "Imported playlist").slice(0, Math.max(1, limits.maxNameLength)).trim();
  const unusable = new Set((input.unavailable ?? []).map((name) => baseName(name).toLowerCase()));
  const unavailable = match.missing.filter((name) => unusable.has(baseName(name).toLowerCase()));
  const missing = match.missing.filter((name) => !unusable.has(baseName(name).toLowerCase()));
  const base = { playlistName, missing, unavailable, repeats: match.repeats, skipped: parsed.skipped, truncated: parsed.truncated };
  if (match.trackIds.length === 0) return { ...base, result: "nothing", added: 0 };
  const saved = await safely(() => send("/api/admin/playlists/save", { name: playlistName, mode: "general", interval: null, weight: 1, jingleMode: false, enabled: true }));
  const id = saved !== null && saved.status >= 200 && saved.status < 300 ? idOf(saved.body) : null;
  if (id === null) return { ...base, result: "failed", added: 0 };
  const outcome = await addInChunks(send, id, match.trackIds, limits.maxTracksPerChange);
  return { ...base, playlistId: id, result: outcome.complete ? "done" : "failed", added: outcome.added };
}

/** Adds the tracks of files that went through later (a retry) to the playlist that was made without them. */
export async function addLater(input: { readonly playlistName: string; readonly playlistId: string; readonly trackIds: readonly string[]; readonly limits: ImportLimits; readonly send: ImportSend }): Promise<readonly string[]> {
  const { playlistName, playlistId, trackIds, limits, send } = input;
  const { added, complete } = await addInChunks(send, playlistId, trackIds, limits.maxTracksPerChange);
  const done = `Added ${added} more ${plural(added, "track", "tracks")} to "${playlistName}".`;
  return complete ? [done] : [`Could not add every track to "${playlistName}". Add them from the Library.`];
}

/** Adds the tracks a request's worth at a time. Stops at the first request that fails. */
async function addInChunks(send: ImportSend, id: string, trackIds: readonly string[], perRequest: number): Promise<{ readonly added: number; readonly complete: boolean }> {
  let added = 0;
  const step = Math.max(1, perRequest);
  for (let start = 0; start < trackIds.length; start += step) {
    const reply = await safely(() => send("/api/admin/playlists/tracks/add", { id, trackIds: trackIds.slice(start, start + step) }));
    const count = reply !== null && reply.status >= 200 && reply.status < 300 ? (reply.body as { added?: unknown } | null)?.added : undefined;
    if (typeof count !== "number") return { added, complete: false };
    added += count;
  }
  return { added, complete: true };
}

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/** The lines about what was left out. */
function leftOut(report: ImportReport): readonly string[] {
  const lines: string[] = [];
  const { missing, repeats, skipped } = report;
  if (missing.length > 0) lines.push(`Skipped ${missing.length} ${plural(missing.length, "entry", "entries")} with no matching file: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? " and more" : ""}.`);
  const { unavailable = [] } = report;
  if (unavailable.length > 0) lines.push(`Skipped ${unavailable.length} ${plural(unavailable.length, "entry", "entries")} whose file was already in the Library or could not be added: ${unavailable.slice(0, 5).join(", ")}${unavailable.length > 5 ? " and more" : ""}.`);
  if (repeats > 0) lines.push(`Left out ${repeats} repeated ${plural(repeats, "entry", "entries")}.`);
  if (skipped > 0) lines.push(`Skipped ${skipped} web ${plural(skipped, "address", "addresses")} or empty ${plural(skipped, "line", "lines")}.`);
  if (report.truncated) lines.push("The file had more entries than the limit; the rest were not read.");
  return lines;
}

/** The short report the panel shows: what was added and what was skipped (ux-spec 5.2). Plain words, no internals. */
export function reportLines(report: ImportReport): readonly string[] {
  const { playlistName: name, added } = report;
  if (report.result === "failed") {
    return [`Could not finish importing "${name}". Try again in a moment.`, ...(added > 0 ? [`${added} ${plural(added, "track was", "tracks were")} added before it stopped.`] : [])];
  }
  const first = report.result === "nothing" ? `No tracks from "${name}" matched the files you added, so no playlist was made.` : `Made the playlist "${name}" with ${added} ${plural(added, "track", "tracks")}.`;
  return [first, ...leftOut(report)];
}

