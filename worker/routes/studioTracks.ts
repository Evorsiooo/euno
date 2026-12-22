import { z } from "zod";
import { hasPermission, type Track } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import type { LibraryRouteServices, LibraryRuntime } from "./library";
import { routeRateLimit } from "./rateLimitSeed";

const querySchema = z.object({
  channelId: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/),
  search: z.string().max(500).optional(),
  /** "yes" for the jingle pads, "no" for the queue's "Add track". */
  jingle: z.enum(["yes", "no"]).optional(),
  after: z.string().regex(/^\d{1,16}\.[0-9a-f-]{36}$/).optional(),
});

function queryOf(input: z.infer<typeof querySchema>, search: string | undefined) {
  const [at = "0", id = ""] = input.after?.split(".") ?? [];
  return {
    ...(search === undefined ? {} : { search }),
    ...(input.jingle === undefined ? {} : { jingle: input.jingle === "yes" }),
    ...(input.after === undefined ? {} : { after: { createdAtUtcMs: Number(at), id } }),
  };
}

function noStore(response: Response): Response {
  response.headers.set("cache-control", "no-store");
  return response;
}

/** What the studio shows of each track. Pads play the file itself, so with `withAddress` a jingle carries it; one without cannot sit on a pad. */
async function studioTracks(library: LibraryRuntime, tracks: readonly Track[], withAddress: boolean) {
  // One look-up for the page: a query per jingle would pass the database's limit per request.
  const urls = withAddress ? await library.audioUrls(tracks.map((t) => t.id)) : new Map<string, string>();
  // A missing picture never holds up the list.
  const covers = await library.coverUrls?.(tracks.map((t) => t.id)).catch(() => undefined);
  return tracks.map((t) => {
    const url = urls.get(t.id);
    const shown = { id: t.id, title: t.title, artist: t.artist, durationMs: t.durationMs, cues: t.cues, isJingle: t.isJingle, coverUrl: covers?.get(t.id) ?? null };
    return url === undefined ? shown : { ...shown, url };
  });
}

/**
 * `GET /api/studio/tracks`: the tracks a DJ can add to the queue or put on a pad. A DJ has no Library
 * access, so this answers only what the studio shows. Never cached.
 */
export function createStudioTrackRoutes<TBindings>(services?: LibraryRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "GET",
      path: "/api/studio/tracks",
      auth: { mode: "required" },
      authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
      rateLimit: routeRateLimit("studio.tracks"),
      inputSchema: querySchema,
      handler: async ({ bindings, input }) => {
        const library = services?.resolveLibrary?.(bindings) ?? null;
        if (library === null) return noStore(jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable"));
        const { searchMaxLength } = await library.settings();
        const search = input.search?.trim();
        if ((search?.length ?? 0) > searchMaxLength) return noStore(jsonError(400, "INVALID_INPUT", "Invalid request parameters"));
        const page = await library.list(queryOf(input, search));
        const last = page.tracks.at(-1);
        const tracks = await studioTracks(library, page.tracks, input.jingle === "yes");
        return noStore(Response.json({ ok: true, tracks, next: page.more && last !== undefined ? `${last.createdAtUtcMs}.${last.id}` : null }));
      },
    }),
  ];
}
