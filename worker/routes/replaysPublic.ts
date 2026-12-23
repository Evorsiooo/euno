import { z } from "zod";
import { SERVER_GROUP, publicCacheControl, type ServerSettings } from "../../platform/settings";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";

export interface PublicReplay {
  readonly id: string;
  readonly title: string;
  readonly hostName: string;
  readonly startedAtUtcMs: number;
  readonly durationMs: number;
}

export interface PublicReplayShow extends PublicReplay {
  readonly description: string;
  readonly allowJumping: boolean;
  /** `url` is null when the track is no longer in the library. */
  readonly tracks: readonly { readonly atMs: number; readonly title: string; readonly artist: string; readonly coverUrl: string | null; readonly durationMs: number; readonly isJingle: boolean; readonly url: string | null }[];
  readonly voice: readonly { readonly atMs: number; readonly durationMs: number; readonly url: string }[];
  /** Present for a show with a DJ desk: what was done at it, and the tracks that were on it. */
  readonly desk?: {
    readonly events: readonly { readonly atMs: number; readonly type: string; readonly payload: Readonly<Record<string, unknown>> }[];
    readonly tracks: Readonly<Record<string, { readonly url: string; readonly coverUrl: string | null; readonly title: string; readonly artist: string; readonly durationMs: number; readonly gainDb: number }>>;
    /** How long a silent desk stays what is heard; null: until the show ends. */
    readonly holdMs: number | null;
  };
}

export interface PublicReplayRuntime {
  list(channelId: string, beforeUtcMs: number): Promise<{ readonly replays: readonly PublicReplay[]; readonly next: number | null }>;
  /** Null unless the show is finished and published. */
  show(channelId: string, id: string): Promise<PublicReplayShow | null>;
  readonly server: () => Promise<ServerSettings>;
}

export interface PublicReplayRouteServices<TBindings> {
  readonly resolvePublicReplays?: (bindings: TBindings) => PublicReplayRuntime | null;
}

const channelId = z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/).default("default");
const cached = { mode: "cacheable-read", cacheControl: publicCacheControl(SERVER_GROUP.defaults) } as const;
const unavailable = (): Response => jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");

/** The public Replays: the list, and one show with what is needed to play it. Both cached; no account ids leave. */
export function createPublicReplayRoutes<TBindings>(services?: PublicReplayRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  const runtimeOf = (bindings: TBindings) => services?.resolvePublicReplays?.(bindings) ?? null;
  const answer = async (runtime: PublicReplayRuntime, body: unknown): Promise<Response> => Response.json(body, { headers: { "cache-control": publicCacheControl(await runtime.server()) } });
  return [
    defineRoute({
      method: "GET",
      path: "/api/replays",
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: { ...cached, cacheKeyParams: ["channelId", "before"] },
      inputSchema: z.object({ channelId, before: z.coerce.number().int().min(0).optional() }),
      handler: async ({ bindings, input }) => {
        const runtime = runtimeOf(bindings);
        if (runtime === null) return unavailable();
        return answer(runtime, { ok: true, ...(await runtime.list(input.channelId, input.before ?? Number.MAX_SAFE_INTEGER)) });
      },
    }),
    defineRoute({
      method: "GET",
      path: "/api/replays/show",
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: { ...cached, cacheKeyParams: ["channelId", "id"] },
      inputSchema: z.object({ channelId, id: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/) }),
      handler: async ({ bindings, input }) => {
        const runtime = runtimeOf(bindings);
        if (runtime === null) return unavailable();
        const show = await runtime.show(input.channelId, input.id);
        return show === null ? jsonError(404, "NOT_FOUND", "Not found") : answer(runtime, { ok: true, replay: show });
      },
    }),
  ];
}
