import { z } from "zod";
import { hasPermission, type Track, type TrackEdit, type TrackQuery } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";

/** What the Library routes need from the host (built in `worker/library.ts`). */
export interface LibraryRuntime {
  readonly settings: () => Promise<{ readonly listPageSize: number; readonly maxTagLength: number; readonly maxBulkTracks: number; readonly searchMaxLength: number }>;
  /** One page, newest first. `more` says whether an older page exists. */
  list(query: Omit<TrackQuery, "limit">): Promise<{ readonly tracks: readonly Track[]; readonly more: boolean }>;
  edit(id: string, edit: TrackEdit): Promise<"done" | "not_found" | "invalid">;
  /** Puts a track back on the air. False when it is gone. Taking one off is the Legal module's part. */
  putBack(id: string): Promise<boolean>;
  /** One track's tags, or `null` when it is gone. */
  track?(id: string): Promise<Track | null>;
  /** A jingle, or in a playlist with Jingle Mode on: played, but not named to listeners. */
  hidden?(track: Track): Promise<boolean>;
  /** The address a browser can play the track from. */
  audioUrl(id: string): Promise<{ readonly url: string } | "not_found" | "unavailable">;
  /** The same for many tracks at once; one without an address is left out. */
  audioUrls(ids: readonly string[]): Promise<ReadonlyMap<string, string>>;
  /** The playlists each track is in, and which tracks a scheduled show plays. */
  usedBy?(ids: readonly string[]): Promise<{ readonly playlists: ReadonlyMap<string, readonly string[]>; readonly scheduled: ReadonlySet<string> }>;
  /** Track pictures, for those that have one. */
  coverUrls?(ids: readonly string[]): Promise<ReadonlyMap<string, string>>;
  /** Moves the tracks to the trash: they can be put back until they are deleted for good. */
  remove(ids: readonly string[]): Promise<void>;
  /** The album the public catalog gives for a new track, when that lookup is on. */
  lookUpAlbum?(title: string, artist: string): Promise<string | null>;
}

export interface LibraryRouteServices<TBindings> {
  readonly resolveLibrary?: (bindings: TBindings) => LibraryRuntime | null;
}

const idSchema = z.string().regex(/^[0-9a-f-]{36}$/);
const cursorSchema = z.string().regex(/^\d{1,16}\.[0-9a-f-]{36}$/);
const listSchema = z.object({
  search: z.string().max(500).optional(),
  jingle: z.enum(["yes", "no"]).optional(),
  after: cursorSchema.optional(),
  /** One track only: the one the screen's address names. */
  id: idSchema.optional(),
});
const cueSchema = z.number().int().min(0).nullable();
const editSchema = z
  .object({
    id: idSchema,
    title: z.string().max(5_000),
    artist: z.string().max(5_000),
    album: z.string().max(5_000),
    cues: z.object({ startMs: cueSchema, introMs: cueSchema, outroMs: cueSchema, endMs: cueSchema }).strict(),
    isJingle: z.boolean(),
    allowLoopMix: z.boolean(),
  })
  .strict();
const lookupSchema = z.object({ title: z.string().trim().min(1).max(300), artist: z.string().trim().min(1).max(300) }).strict();
const deleteSchema = z.object({ ids: z.array(idSchema).min(1).max(500) }).strict();

/** What the screen needs of one track. The stored-object id and the repeat-avoidance keys stay on the server. */
export interface TrackRow {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly durationMs: number;
  readonly bpm: number | null;
  readonly integratedLufs: number | null;
  readonly cues: Track["cues"];
  readonly isJingle: boolean;
  readonly allowLoopMix: boolean;
  readonly createdAtUtcMs: number;
  readonly coverUrl: string | null;
  readonly playlists: readonly string[];
  /** A scheduled show plays a playlist this track is in. */
  readonly inShow: boolean;
}

function toRow(track: Track, coverUrl: string | null, playlists: readonly string[], inShow: boolean): TrackRow {
  return {
    coverUrl,
    playlists,
    inShow,
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album,
    durationMs: track.durationMs,
    bpm: track.bpm,
    integratedLufs: track.integratedLufs,
    cues: track.cues,
    isJingle: track.isJingle,
    ...(track.blocked === true ? { blocked: true } : {}),
    allowLoopMix: track.allowLoopMix,
    createdAtUtcMs: track.createdAtUtcMs,
  };
}

function queryOf(input: z.infer<typeof listSchema>): Omit<TrackQuery, "limit"> {
  const [at = "0", id = ""] = input.after?.split(".") ?? [];
  return {
    ...(input.search === undefined ? {} : { search: input.search.trim() }),
    ...(input.jingle === undefined ? {} : { jingle: input.jingle === "yes" }),
    ...(input.after === undefined ? {} : { after: { createdAtUtcMs: Number(at), id } }),
  };
}

async function pageOf(runtime: LibraryRuntime, input: z.infer<typeof listSchema>) {
  if (input.id === undefined) return runtime.list(queryOf(input));
  const one = await runtime.track?.(input.id);
  return { tracks: one ? [one] : [], more: false };
}

/** One page of the table with what each row shows, and the limits the screen checks against. */
async function listAnswer(runtime: LibraryRuntime, input: z.infer<typeof listSchema>) {
  const page = await pageOf(runtime, input);
  const last = page.tracks.at(-1);
  const ids = page.tracks.map((t) => t.id);
  // A missing picture never stops the list.
  const covers = await runtime.coverUrls?.(ids).catch(() => undefined);
  const used = await runtime.usedBy?.(ids);
  const tracks = page.tracks.map((t) => toRow(t, covers?.get(t.id) ?? null, used?.playlists.get(t.id) ?? [], used?.scheduled.has(t.id) ?? false));
  const { maxTagLength, maxBulkTracks } = await runtime.settings();
  return { ok: true, tracks, limits: { maxTagLength, maxBulkTracks }, next: page.more && last !== undefined ? `${last.createdAtUtcMs}.${last.id}` : null };
}

function noStore(response: Response): Response {
  response.headers.set("cache-control", "no-store");
  return response;
}

/**
 * The Library admin routes (ux-spec 5.2): list, edit one track, put one back on the air, delete several. Adding tracks is the upload
 * routes. Everything needs `library:write` (admins and Music managers, site-wide) and is never cached.
 */
export function createLibraryRoutes<TBindings>(services?: LibraryRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  const library = (bindings: TBindings) => services?.resolveLibrary?.(bindings) ?? null;
  const unavailable = () => noStore(jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable"));
  const invalid = () => noStore(jsonError(400, "INVALID_INPUT", "Invalid request parameters"));
  const allowed = ({ principal }: { principal: Parameters<typeof hasPermission>[0] }) => hasPermission(principal, "library:write");
  return [
    defineRoute({
      method: "GET",
      path: "/api/admin/library",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.library.read"),
      inputSchema: listSchema,
      handler: async ({ bindings, input }) => {
        const runtime = library(bindings);
        if (runtime === null) return unavailable();
        const { searchMaxLength } = await runtime.settings();
        if ((input.search?.length ?? 0) > searchMaxLength) return invalid();
        return noStore(Response.json(await listAnswer(runtime, input)));
      },
    }),
    defineRoute({
      method: "GET",
      path: "/api/admin/library/preview",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.library.read"),
      inputSchema: z.object({ id: idSchema }),
      handler: async ({ bindings, input }) => {
        const runtime = library(bindings);
        if (runtime === null) return unavailable();
        const audio = await runtime.audioUrl(input.id);
        if (audio === "unavailable") return unavailable();
        if (audio === "not_found") return noStore(jsonError(404, "NOT_FOUND", "Not found"));
        return noStore(Response.json({ ok: true, url: audio.url }));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/library/lookup",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.library.lookup"),
      inputSchema: lookupSchema,
      handler: async ({ bindings, input }) => {
        const runtime = library(bindings);
        if (runtime === null) return unavailable();
        return noStore(Response.json({ ok: true, album: (await runtime.lookUpAlbum?.(input.title, input.artist)) ?? null }));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/library/edit",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.library.write"),
      inputSchema: editSchema,
      audit: ({ input }) => ({ action: "library.track_edit", target: input.id }),
      handler: async ({ bindings, input }) => {
        const runtime = library(bindings);
        if (runtime === null) return unavailable();
        const { id, ...edit } = input;
        const result = await runtime.edit(id, edit);
        if (result === "invalid") return invalid();
        return noStore(result === "done" ? Response.json({ ok: true }) : jsonError(404, "NOT_FOUND", "Not found"));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/library/restore",
      auth: { mode: "required" },
      // The same role the Legal module asks for before it changes what is on the air.
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.library.write"),
      inputSchema: z.object({ id: idSchema }).strict(),
      audit: ({ input }) => ({ action: "library.track_restore", target: input.id }),
      handler: async ({ bindings, input }) => {
        const runtime = library(bindings);
        if (runtime === null) return unavailable();
        return noStore((await runtime.putBack(input.id)) ? Response.json({ ok: true }) : jsonError(404, "NOT_FOUND", "Not found"));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/library/delete",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.library.write"),
      inputSchema: deleteSchema,
      audit: ({ input }) => ({ action: "library.track_delete", target: String(new Set(input.ids).size) }),
      handler: async ({ bindings, input }) => {
        const runtime = library(bindings);
        if (runtime === null) return unavailable();
        const ids = [...new Set(input.ids)];
        const { maxBulkTracks } = await runtime.settings();
        if (ids.length > maxBulkTracks) return invalid();
        await runtime.remove(ids);
        return noStore(Response.json({ ok: true }));
      },
    }),
  ];
}
