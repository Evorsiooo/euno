import { z } from "zod";
import { hasPermission, PLAYLIST_MODES, type Playlist, type PlaylistDraft, type PlaylistTrack } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";

/** The admin's limits the screen needs to check a form before it sends it. */
export interface PlaylistLimits {
  readonly maxPlaylists: number;
  readonly maxNameLength: number;
  readonly maxOncePerSongs: number;
  readonly maxOncePerMinutes: number;
  readonly maxWeight: number;
  readonly maxTracksPerChange: number;
  readonly maxTracksPerPlaylist: number;
  readonly trackPageSize: number;
  readonly maxPlayWindows: number;
}

/** What the playlist routes need from the host (built in `worker/playlists.ts`). */
export interface PlaylistRuntime {
  readonly settings: () => Promise<PlaylistLimits>;
  /** Track pictures, for those that have one. */
  coverUrls?(ids: readonly string[]): Promise<ReadonlyMap<string, string>>;
  list(): Promise<{ readonly playlists: readonly Playlist[]; readonly limits: PlaylistLimits }>;
  /** Null when the playlist does not exist. */
  tracks(id: string, after?: { readonly position: number; readonly trackId: string }): Promise<{ readonly tracks: readonly PlaylistTrack[]; readonly more: boolean } | null>;
  save(id: string | null, draft: PlaylistDraft): Promise<{ readonly result: "done"; readonly id: string } | { readonly result: "invalid" | "limit" | "fallback_taken" | "not_found" }>;
  delete(id: string): Promise<boolean>;
  addTracks(id: string, trackIds: readonly string[]): Promise<{ readonly result: "done"; readonly added: number } | { readonly result: "invalid" | "limit" | "not_found" }>;
  removeTracks(id: string, trackIds: readonly string[]): Promise<"done" | "invalid" | "not_found">;
  moveTrack(id: string, trackId: string, direction: "up" | "down"): Promise<"done" | "unchanged" | "not_found">;
}

export interface PlaylistRouteServices<TBindings> {
  readonly resolvePlaylists?: (bindings: TBindings) => PlaylistRuntime | null;
}

const idSchema = z.string().regex(/^[0-9a-f-]{36}$/);
const cursorSchema = z.string().regex(/^\d{1,16}\.[0-9a-f-]{36}$/);
const draftFields = {
  name: z.string().max(5_000),
  mode: z.enum(PLAYLIST_MODES),
  interval: z.number().int().nullable(),
  weight: z.number().int(),
  jingleMode: z.boolean(),
  enabled: z.boolean(),
  hours: z
    .object({
      days: z.array(z.number().int()).max(7),
      windows: z.array(z.object({ fromMinute: z.number().int(), toMinute: z.number().int() }).strict()).max(200),
      fromDate: z.string().max(10).nullable(),
      toDate: z.string().max(10).nullable(),
    })
    .strict()
    .nullable()
    .optional(),
};
const saveSchema = z.object({ id: idSchema.optional(), ...draftFields }).strict();
const tracksQuerySchema = z.object({ id: idSchema, after: cursorSchema.optional() });
const idOnlySchema = z.object({ id: idSchema }).strict();
const trackIdsSchema = z.object({ id: idSchema, trackIds: z.array(idSchema).min(1).max(500) }).strict();
const moveSchema = z.object({ id: idSchema, trackId: idSchema, direction: z.enum(["up", "down"]) }).strict();

function noStore(response: Response): Response {
  response.headers.set("cache-control", "no-store");
  return response;
}

/**
 * The playlist admin routes (ux-spec 5.3): list, save, delete, and the tracks of one playlist. Everything needs
 * `library:write` (admins and Music managers, site-wide) and is never cached. The details are saved together; the tracks change one
 * request at a time.
 */
export function createPlaylistRoutes<TBindings>(services?: PlaylistRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  const playlists = (bindings: TBindings) => services?.resolvePlaylists?.(bindings) ?? null;
  const unavailable = () => noStore(jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable"));
  const invalid = () => noStore(jsonError(400, "INVALID_INPUT", "Invalid request parameters"));
  const notFound = () => noStore(jsonError(404, "NOT_FOUND", "Not found"));
  const allowed = ({ principal }: { principal: Parameters<typeof hasPermission>[0] }) => hasPermission(principal, "library:write");
  return [
    defineRoute({
      method: "GET",
      path: "/api/admin/playlists",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.playlists.read"),
      inputSchema: z.object({}),
      handler: async ({ bindings }) => {
        const runtime = playlists(bindings);
        if (runtime === null) return unavailable();
        const { playlists: rows, limits } = await runtime.list();
        return noStore(Response.json({ ok: true, playlists: rows, limits }));
      },
    }),
    defineRoute({
      method: "GET",
      path: "/api/admin/playlists/tracks",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.playlists.read"),
      inputSchema: tracksQuerySchema,
      handler: async ({ bindings, input }) => {
        const runtime = playlists(bindings);
        if (runtime === null) return unavailable();
        const [position = "0", trackId = ""] = input.after?.split(".") ?? [];
        const page = await runtime.tracks(input.id, input.after === undefined ? undefined : { position: Number(position), trackId });
        if (page === null) return notFound();
        const last = page.tracks.at(-1);
        // A missing picture never stops the list.
        const covers = await runtime.coverUrls?.(page.tracks.map((t) => t.id)).catch(() => undefined);
        const tracks = page.tracks.map((t) => ({ ...t, coverUrl: covers?.get(t.id) ?? null }));
        return noStore(Response.json({ ok: true, tracks, next: page.more && last !== undefined ? `${last.position}.${last.id}` : null }));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/playlists/save",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.playlists.write"),
      inputSchema: saveSchema,
      audit: ({ input }) => ({ action: "playlist.save", target: input.name.trim().slice(0, 100) }),
      handler: async ({ bindings, input }) => {
        const runtime = playlists(bindings);
        if (runtime === null) return unavailable();
        const { id, hours, ...draft } = input;
        const outcome = await runtime.save(id ?? null, { ...draft, ...(hours === undefined ? {} : { hours }) });
        switch (outcome.result) {
          case "done":
            return noStore(Response.json({ ok: true, id: outcome.id }));
          case "invalid":
            return invalid();
          case "limit":
            return noStore(jsonError(409, "LIMIT_REACHED", "Limit reached"));
          case "fallback_taken":
            return noStore(jsonError(409, "CONFLICT", "Conflict"));
          default:
            return notFound();
        }
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/playlists/delete",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.playlists.write"),
      inputSchema: idOnlySchema,
      audit: () => ({ action: "playlist.delete", target: null }),
      handler: async ({ bindings, input }) => {
        const runtime = playlists(bindings);
        if (runtime === null) return unavailable();
        return noStore((await runtime.delete(input.id)) ? Response.json({ ok: true }) : jsonError(404, "NOT_FOUND", "Not found"));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/playlists/tracks/add",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.playlists.write"),
      inputSchema: trackIdsSchema,
      audit: () => ({ action: "playlist.tracks_change", target: null }),
      handler: async ({ bindings, input }) => {
        const runtime = playlists(bindings);
        if (runtime === null) return unavailable();
        const outcome = await runtime.addTracks(input.id, [...new Set(input.trackIds)]);
        if (outcome.result === "done") return noStore(Response.json({ ok: true, added: outcome.added }));
        if (outcome.result === "limit") return noStore(jsonError(409, "LIMIT_REACHED", "Limit reached"));
        return outcome.result === "invalid" ? invalid() : notFound();
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/playlists/tracks/remove",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.playlists.write"),
      inputSchema: trackIdsSchema,
      audit: () => ({ action: "playlist.tracks_change", target: null }),
      handler: async ({ bindings, input }) => {
        const runtime = playlists(bindings);
        if (runtime === null) return unavailable();
        const outcome = await runtime.removeTracks(input.id, [...new Set(input.trackIds)]);
        if (outcome === "done") return noStore(Response.json({ ok: true }));
        return outcome === "invalid" ? invalid() : notFound();
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/playlists/tracks/move",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.playlists.write"),
      inputSchema: moveSchema,
      audit: () => ({ action: "playlist.tracks_change", target: null }),
      handler: async ({ bindings, input }) => {
        const runtime = playlists(bindings);
        if (runtime === null) return unavailable();
        const outcome = await runtime.moveTrack(input.id, input.trackId, input.direction);
        return outcome === "not_found" ? notFound() : noStore(Response.json({ ok: true, moved: outcome === "done" }));
      },
    }),
  ];
}
