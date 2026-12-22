import { z } from "zod";
import { hasPermission, type PlayedTrack } from "../../platform/contracts";
import { SERVER_GROUP, publicCacheControl } from "../../platform/settings";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";

export interface HistoryQuery {
  readonly channelId: string;
  readonly fromUtcMs?: number;
  readonly toUtcMs?: number;
  readonly includeJingles: boolean;
}

export interface HistoryRuntime {
  /** One page, newest first, of what has started by now. `more` says whether an older page exists. */
  list(query: HistoryQuery): Promise<{ readonly tracks: readonly PlayedTrack[]; readonly more: boolean }>;
  /** The latest tracks that started, newest first, jingles left out. */
  recent(channelId: string): Promise<readonly PlayedTrack[]>;
}

export interface HistoryRouteServices<TBindings> {
  readonly resolveHistory?: (bindings: TBindings) => HistoryRuntime | null;
}

const timeSchema = z.coerce.number().int().min(0).max(8_640_000_000_000_000);
const querySchema = z.object({
  channelId: z.string().min(1).max(64).default("default"),
  from: timeSchema.optional(),
  /** Older entries than this: the end of the day range, or where the last page stopped. */
  to: timeSchema.optional(),
  jingles: z.enum(["0", "1"]).optional(),
});

const channelSchema = z.object({ channelId: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/).default("default") });

/**
 * `GET /api/history/recent`: the last few tracks, for the public Home and any website. Public and cached; only title,
 * artist and start time leave the server.
 */
function recentRoute<TBindings>(services?: HistoryRouteServices<TBindings>): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "GET",
    path: "/api/history/recent",
    auth: { mode: "public" },
    authorize: () => true,
    rateLimit: { mode: "cacheable-read", cacheControl: publicCacheControl(SERVER_GROUP.defaults), cacheKeyParams: ["channelId"] },
    inputSchema: channelSchema,
    handler: async ({ bindings, input }) => {
      const history = services?.resolveHistory?.(bindings) ?? null;
      if (history === null) return jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
      const entries = (await history.recent(input.channelId)).map((track) => ({ startedAtUtcMs: track.startedAtUtcMs, title: track.title, artist: track.artist }));
      return Response.json({ ok: true, entries }, { headers: { "cache-control": publicCacheControl(SERVER_GROUP.defaults) } });
    },
  });
}

/** `GET /api/admin/history`: what the station played, for admins only. No ids and nothing about listeners. */
export function createHistoryRoutes<TBindings>(services?: HistoryRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  return [
    recentRoute(services),
    defineRoute({
      method: "GET",
      path: "/api/admin/history",
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.history.read"),
      inputSchema: querySchema,
      handler: async ({ bindings, input }) => {
        const history = services?.resolveHistory?.(bindings) ?? null;
        if (history === null) return jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
        const page = await history.list({
          channelId: input.channelId,
          includeJingles: input.jingles === "1",
          ...(input.from === undefined ? {} : { fromUtcMs: input.from }),
          ...(input.to === undefined ? {} : { toUtcMs: input.to }),
        });
        const last = page.tracks.at(-1);
        const entries = page.tracks.map((track) => ({ startedAtUtcMs: track.startedAtUtcMs, title: track.title, artist: track.artist, isJingle: track.isJingle, djName: track.djName }));
        return Response.json({ ok: true, entries, next: page.more && last !== undefined ? last.startedAtUtcMs : null }, { headers: { "cache-control": "no-store" } });
      },
    }),
  ];
}
