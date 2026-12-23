import { field } from "../../../app/entities/session/json";

/**
 * Reads a station from AzuraCast's own API, in the admin's browser. The key goes only to that AzuraCast, never
 * to this station. Shapes and paths are from AzuraCast's published API description and source (main branch, read
 * 2026-12-23: https://github.com/AzuraCast/AzuraCast, `web/static/openapi.yml`, `backend/config/routes`).
 * INFERRED: nothing here has been run against a real AzuraCast.
 */

export type SourceFetch = (url: string, init: RequestInit) => Promise<Response>;

/** Why a read failed: the address did not answer (or does not allow this site), the key was refused, or the answer made no sense. */
export type SourceProblem = "unreachable" | "refused" | "not_found" | "unexpected";

export class SourceError extends Error {
  constructor(readonly problem: SourceProblem) {
    super(problem);
  }
}

export interface SourceSchedule {
  readonly start: number;
  readonly end: number;
  /** 1 is Monday, 7 is Sunday; empty means every day. */
  readonly days: readonly number[];
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly playOnce: boolean;
}

export interface SourcePlaylist {
  readonly id: number;
  readonly name: string;
  readonly type: string;
  readonly source: string;
  readonly order: string;
  readonly enabled: boolean;
  readonly jingle: boolean;
  readonly perSongs: number;
  readonly perMinutes: number;
  readonly weight: number;
  readonly requests: boolean;
  readonly options: readonly string[];
  readonly schedule: readonly SourceSchedule[];
}

export interface SourceFile {
  readonly id: number;
  readonly path: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly lyrics: string;
  /** Seconds from the start of the file, or null when not set. */
  readonly cueIn: number | null;
  readonly cueOut: number | null;
  readonly nextStart: number | null;
  readonly fades: boolean;
  readonly playlistIds: readonly number[];
}

export interface SourceStreamer {
  readonly username: string;
  readonly displayName: string;
  readonly active: boolean;
  readonly schedule: readonly SourceSchedule[];
}

export interface SourceStation {
  readonly name: string;
  readonly timeZone: string | null;
  readonly playlists: readonly SourcePlaylist[];
  readonly files: readonly SourceFile[];
  /** Null when the key may not read them. */
  readonly streamers: readonly SourceStreamer[] | null;
  /** For sequential playlists, the file ids in their order. */
  readonly orders: ReadonlyMap<number, readonly number[]>;
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const seconds = (value: unknown): number | null => {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null;
};

function schedule(value: unknown): readonly SourceSchedule[] {
  return list(value).map((item) => ({
    start: num(field(item, "start_time")),
    end: num(field(item, "end_time")),
    days: list(field(item, "days")).map(Number).filter((day) => day >= 1 && day <= 7),
    startDate: text(field(item, "start_date")) || null,
    endDate: text(field(item, "end_date")) || null,
    playOnce: field(item, "loop_once") === true,
  }));
}

export function readPlaylist(row: unknown): SourcePlaylist {
  return {
    id: num(field(row, "id")),
    name: text(field(row, "name")),
    type: text(field(row, "type")),
    source: text(field(row, "source")),
    order: text(field(row, "order")),
    enabled: field(row, "is_enabled") !== false,
    jingle: field(row, "is_jingle") === true,
    perSongs: num(field(row, "play_per_songs")),
    perMinutes: num(field(row, "play_per_minutes")),
    weight: num(field(row, "weight")),
    requests: field(row, "include_in_requests") === true,
    options: list(field(row, "backend_options")).map(text).filter(Boolean),
    schedule: schedule(field(row, "schedule_items")),
  };
}

export function readFile(row: unknown): SourceFile {
  const extra = field(row, "extra_metadata");
  return {
    id: num(field(row, "id")),
    path: text(field(row, "path")),
    title: text(field(row, "title")),
    artist: text(field(row, "artist")),
    album: text(field(row, "album")),
    lyrics: text(field(row, "lyrics")),
    cueIn: seconds(field(extra, "cue_in")),
    cueOut: seconds(field(extra, "cue_out")),
    nextStart: seconds(field(extra, "cross_start_next")),
    fades: seconds(field(extra, "fade_in")) !== null || seconds(field(extra, "fade_out")) !== null || field(extra, "amplify") != null,
    playlistIds: list(field(row, "playlists")).map((entry) => num(field(entry, "id"))).filter(Boolean),
  };
}

export function readStreamer(row: unknown): SourceStreamer {
  return {
    username: text(field(row, "streamer_username")),
    displayName: text(field(row, "display_name")),
    active: field(row, "is_active") !== false,
    schedule: schedule(field(row, "schedule_items")),
  };
}

/** The address as typed, made into the API's base. Null when it is not a web address this page may call. */
export function apiBase(typed: string, pageIsSecure: boolean): string | null {
  const trimmed = typed.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && !pageIsSecure)) return null;
  const path = url.pathname.replace(/\/+$/, "").replace(/\/api$/, "");
  return `${url.origin}${path}/api`;
}

export interface SourceOptions {
  readonly base: string;
  readonly key: string;
  readonly fetch: SourceFetch;
  readonly signal: AbortSignal;
  readonly pageSize: number;
  readonly requestSeconds: number;
  readonly downloadSeconds: number;
}

export function sourceClient(options: SourceOptions) {
  async function ask(path: string, seconds_: number): Promise<Response> {
    const limit = new AbortController();
    const stop = () => limit.abort();
    const timer = setTimeout(stop, seconds_ * 1000);
    options.signal.addEventListener("abort", stop);
    let response: Response;
    try {
      response = await options.fetch(`${options.base}${path}`, { headers: { "X-API-Key": options.key }, credentials: "omit", signal: limit.signal });
      // Read the body while the time limit still applies.
      response = new Response(await response.blob(), { status: response.status, headers: response.headers });
    } catch (error) {
      if (options.signal.aborted) throw error;
      throw new SourceError("unreachable");
    } finally {
      clearTimeout(timer);
      options.signal.removeEventListener("abort", stop);
    }
    if (response.status === 401 || response.status === 403) throw new SourceError("refused");
    if (response.status === 404) throw new SourceError("not_found");
    if (!response.ok) throw new SourceError("unexpected");
    return response;
  }

  async function json(path: string): Promise<unknown> {
    const response = await ask(path, options.requestSeconds);
    try {
      return await response.json();
    } catch {
      throw new SourceError("unexpected");
    }
  }

  /** Nothing when AzuraCast answers but not with this (no permission, say). A lost connection still stops the run. */
  async function optional<T>(read: Promise<T>): Promise<T | null> {
    try {
      return await read;
    } catch (error) {
      if (error instanceof SourceError && error.problem !== "unreachable") return null;
      throw error;
    }
  }

  /** Every row of a list, page by page. An install that answers with a plain list gives everything at once. */
  async function rows(path: string): Promise<readonly unknown[]> {
    const all: unknown[] = [];
    for (let page = 1; ; page += 1) {
      const body = await json(`${path}?rowCount=${options.pageSize}&current=${page}`);
      if (Array.isArray(body)) return body as unknown[];
      const found = field(body, "rows");
      if (!Array.isArray(found)) throw new SourceError("unexpected");
      all.push(...(found as unknown[]));
      if (found.length === 0 || page >= num(field(body, "total_pages"))) return all;
    }
  }

  return {
    async station(id: string): Promise<SourceStation> {
      const at = `/station/${encodeURIComponent(id)}`;
      const info = await json(at);
      const playlists = (await rows(`${at}/playlists`)).map(readPlaylist);
      const files = (await rows(`${at}/files`)).map(readFile);
      const streamers = (await optional(rows(`${at}/streamers`)))?.map(readStreamer) ?? null;
      const orders = new Map<number, readonly number[]>();
      for (const playlist of playlists.filter((p) => p.order === "sequential" && p.source === "songs")) {
        const order = await optional(json(`${at}/playlist/${playlist.id}/order`));
        orders.set(playlist.id, list(order).map((entry) => num(field(entry, "media", "id"))).filter(Boolean));
      }
      return { name: text(field(info, "name")), timeZone: text(field(info, "timezone")) || null, playlists, files, streamers, orders };
    },
    async download(stationId: string, fileId: number): Promise<Blob> {
      return (await ask(`/station/${encodeURIComponent(stationId)}/file/${fileId}/play`, options.downloadSeconds)).blob();
    },
  };
}
