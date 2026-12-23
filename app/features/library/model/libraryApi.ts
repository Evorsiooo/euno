import { field } from "../../../entities/session/json";
import { sessionFetch } from "../../../entities/session/sessionFetch";

/** One track as the Library list gives it (the screen needs nothing more). */
export type TrackRow = {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly durationMs: number;
  readonly cues: Cues;
  readonly isJingle: boolean;
  /** Taken off the air: listeners never hear it. */
  readonly blocked?: boolean;
  readonly allowLoopMix: boolean;
  readonly coverUrl: string | null;
  /** 0 when the server did not say. */
  readonly createdAtUtcMs: number;
  /** The names of the playlists it is in. */
  readonly playlists: readonly string[];
  /** A scheduled show plays one of them. */
  readonly inShow: boolean;
};

/** The admin's limits, read with the list. Null when the answer did not say. */
export type LibraryLimits = { readonly maxTagLength: number; readonly maxBulkTracks: number };

export type Cues = { readonly startMs: number | null; readonly introMs: number | null; readonly outroMs: number | null; readonly endMs: number | null };

/** The jingle filter of the table. */
export type JingleFilter = "all" | "yes" | "no";

export type Reply = { readonly status: number; readonly body: unknown };

/** What a request to the Library routes came back as. The screen picks one sentence per outcome and never shows the server's words. */
export type LibraryOutcome =
  | { readonly kind: "ok" }
  | { readonly kind: "invalid" }
  | { readonly kind: "not_found" }
  | { readonly kind: "rate_limited" }
  | { readonly kind: "unavailable" };

/** Sends one request. Gives null when the network failed; a cancelled request rejects so the caller can ignore it. */
export async function send(method: "GET" | "POST", path: string, body: unknown, signal: AbortSignal): Promise<Reply | null> {
  try {
    const response = await sessionFetch(path, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      credentials: "same-origin",
      signal,
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  } catch (error) {
    if (signal.aborted) throw error;
    return null;
  }
}

/** Turns an answer into an outcome. Exported for tests. */
export function outcomeOf(reply: Reply | null): LibraryOutcome {
  if (reply === null) return { kind: "unavailable" };
  if (reply.status >= 200 && reply.status < 300) return { kind: "ok" };
  if (reply.status === 429) return { kind: "rate_limited" };
  const code = field(reply.body, "error", "code");
  if (code === "INVALID_INPUT") return { kind: "invalid" };
  if (code === "NOT_FOUND") return { kind: "not_found" };
  return { kind: "unavailable" };
}

function cue(value: unknown): number | null | undefined {
  if (value === null) return null;
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
}

/** The parts of a row the screen can do without. */
function extrasOf(item: unknown): Pick<TrackRow, "coverUrl" | "createdAtUtcMs" | "playlists" | "inShow"> {
  const coverUrl = field(item, "coverUrl");
  const createdAt = field(item, "createdAtUtcMs");
  const playlists = field(item, "playlists");
  return {
    coverUrl: typeof coverUrl === "string" ? coverUrl : null,
    createdAtUtcMs: typeof createdAt === "number" ? createdAt : 0,
    playlists: Array.isArray(playlists) ? (playlists as unknown[]).filter((name): name is string => typeof name === "string") : [],
    inShow: field(item, "inShow") === true,
  };
}

function rowOf(item: unknown): TrackRow | null {
  const id = field(item, "id");
  const title = field(item, "title");
  const artist = field(item, "artist");
  const album = field(item, "album");
  const durationMs = field(item, "durationMs");
  const startMs = cue(field(item, "cues", "startMs"));
  const introMs = cue(field(item, "cues", "introMs"));
  const outroMs = cue(field(item, "cues", "outroMs"));
  const endMs = cue(field(item, "cues", "endMs"));
  if (typeof id !== "string" || typeof title !== "string" || typeof artist !== "string" || typeof album !== "string") return null;
  if (typeof durationMs !== "number" || startMs === undefined || introMs === undefined || outroMs === undefined || endMs === undefined) return null;
  return {
    id,
    title,
    artist,
    album,
    durationMs,
    cues: { startMs, introMs, outroMs, endMs },
    isJingle: field(item, "isJingle") === true,
    ...(field(item, "blocked") === true ? { blocked: true } : {}),
    allowLoopMix: field(item, "allowLoopMix") === true,
    ...extrasOf(item),
  };
}

/** Reads one page of the list answer. Null when it does not have the expected shape. Exported for tests. */
export function pageFromAnswer(body: unknown): { readonly tracks: readonly TrackRow[]; readonly next: string | null; readonly limits: LibraryLimits | null } | null {
  const tracks = field(body, "tracks");
  const next = field(body, "next");
  if (!Array.isArray(tracks) || (next !== null && typeof next !== "string")) return null;
  const rows: TrackRow[] = [];
  for (const item of tracks as unknown[]) {
    const row = rowOf(item);
    if (row === null) return null;
    rows.push(row);
  }
  const maxTagLength = field(body, "limits", "maxTagLength");
  const maxBulkTracks = field(body, "limits", "maxBulkTracks");
  const limits = typeof maxTagLength === "number" && typeof maxBulkTracks === "number" ? { maxTagLength, maxBulkTracks } : null;
  return { tracks: rows, next: next ?? null, limits };
}

export function listPath(search: string, jingle: JingleFilter, after: string | null): string {
  const query = new URLSearchParams();
  if (search !== "") query.set("search", search);
  if (jingle !== "all") query.set("jingle", jingle);
  if (after !== null) query.set("after", after);
  const text = query.toString();
  return text === "" ? "/api/admin/library" : `/api/admin/library?${text}`;
}
