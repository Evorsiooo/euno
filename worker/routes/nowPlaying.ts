import { z } from "zod";
import type { NowPlayingStore } from "../../platform/contracts";
import { SERVER_GROUP, publicCacheControl, type ServerSettings } from "../../platform/settings";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";

/** What the now-playing route needs from the host. */
export interface NowPlayingRuntime {
  readonly store: NowPlayingStore;
  /** The `server` settings (cache times). */
  readonly server: () => Promise<ServerSettings>;
  /** Lets the Auto-DJ bring the row up to date before it is read. Never throws. */
  readonly refresh?: (channelId: string) => Promise<void>;
}

export interface NowPlayingRouteServices<TBindings> {
  readonly resolveNowPlaying?: (bindings: TBindings) => NowPlayingRuntime | null;
}

const inputSchema = z.object({
  channelId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .default("default"),
});

/**
 * `GET /api/now-playing`: what the station is playing, for the player and for any website. Public and cached
 * (only `channelId` is part of the cache key, so extra query strings get the cached answer); it reads one row (after
 * letting the Auto-DJ top up its timeline when that runs low), does no coordinator work, and holds no private data. A station that never wrote a row answers as offline.
 */
export function createNowPlayingRoute<TBindings>(services?: NowPlayingRouteServices<TBindings>): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "GET",
    path: "/api/now-playing",
    auth: { mode: "public" },
    authorize: () => true,
    rateLimit: { mode: "cacheable-read", cacheControl: publicCacheControl(SERVER_GROUP.defaults), cacheKeyParams: ["channelId"] },
    inputSchema,
    handler: async ({ bindings, input }) => {
      const runtime = services?.resolveNowPlaying?.(bindings) ?? null;
      if (runtime === null) return jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
      await runtime.refresh?.(input.channelId);
      const [stored, server] = await Promise.all([runtime.store.read(input.channelId), runtime.server()]);
      const body = stored === null
        ? { ok: true, nowPlaying: { mode: "offline", track: null, voiceLive: false, updatedAtUtcMs: null } }
        : { ok: true, nowPlaying: { ...stored.snapshot, updatedAtUtcMs: stored.updatedAtUtcMs } };
      return Response.json(body, { headers: { "cache-control": publicCacheControl(server) } });
    },
  });
}
