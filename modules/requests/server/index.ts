import { z } from "zod";
import { foldText, hasPermission } from "../../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../../../worker/http/defineRoute";
import { moduleRateLimit, type ModuleContext, type ServerModule } from "../../serverTypes";
import { requestsManifest as manifest } from "../manifest";
import { requestsSettings } from "./settings";
import { addRequest, anyOpen, claim, forgetOld, MIGRATIONS, openSongs, playlists, release, saveOpenPlaylists, secondsToWait, waiting } from "./store";

/** The most one save may name: the highest the admin's "listed playlists" can be. */
const PLAYLIST_BOUND = 2_000;

const id = z.string().min(1).max(128);
const channelId = z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/).default("default");
const noStore = { headers: { "cache-control": "no-store" } };

/** Puts waiting requests into the music, oldest first, and says which made it. */
async function play(context: ModuleContext, channel: string): Promise<ReadonlySet<string>> {
  const rules = await context.readSettings(requestsSettings);
  const played = new Set<string>();
  for (const request of (await waiting(context.database, channel, rules, Date.now())).slice(0, rules.playedAtOnce)) {
    const claimed = await claim(context.database, request.id, "queued");
    if (claimed === null) continue;
    if (!(await context.queue.append(channel, claimed.trackId))) {
      await release(context.database, request.id);
      break;
    }
    played.add(request.id);
  }
  return played;
}

/** A picture that cannot be looked up leaves the note tile, never an error. */
async function withCovers<T>(context: ModuleContext, items: readonly T[], trackId: (item: T) => string): Promise<readonly (T & { coverUrl: string | null })[]> {
  const covers = await context.coverUrls(items.map(trackId)).catch(() => null);
  return items.map((item) => ({ ...item, coverUrl: covers?.get(trackId(item)) ?? null }));
}

/**
 * There is no timer, so requests a show left waiting go into the music when somebody next opens Home. The answer
 * there is shared for a minute, which keeps this rare, and it never holds that answer up with an error.
 */
async function playLeftovers(context: ModuleContext): Promise<void> {
  try {
    if ((await context.readSettings(requestsSettings)).playWithoutDj && (await context.queue.show("default")) === null) await play(context, "default");
  } catch {
    // They stay waiting for the next look.
  }
}

/** The request is already saved, so a failure here leaves it waiting and is not the listener's problem. */
async function playNow(context: ModuleContext, channel: string, requestId: string): Promise<boolean> {
  try {
    if (!(await context.readSettings(requestsSettings)).playWithoutDj || (await context.queue.show(channel)) !== null) return false;
    return (await play(context, channel)).has(requestId);
  } catch {
    return false;
  }
}

function listenerRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "GET",
      path: `${manifest.apiPrefix}/open`,
      auth: { mode: "public" },
      authorize: () => true,
      // This read can put waiting requests into the music, so a visitor who keeps missing the stored answer is limited.
      rateLimit: { mode: "cacheable-read", cacheControl: `public, max-age=${requestsSettings.defaults.cacheSeconds}`, onMiss: moduleRateLimit(manifest.id, requestsSettings, "openCheck") },
      inputSchema: z.object({}),
      handler: async () => {
        const open = await anyOpen(context.database);
        await playLeftovers(context);
        const { cacheSeconds } = await context.readSettings(requestsSettings);
        return Response.json({ ok: true, open }, { headers: { "cache-control": cacheSeconds === 0 ? "no-store" : `public, max-age=${cacheSeconds}` } });
      },
    }),
    defineRoute({
      method: "GET",
      path: `${manifest.apiPrefix}/songs`,
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: moduleRateLimit(manifest.id, requestsSettings, "search"),
      inputSchema: z.object({ q: z.string().max(100).default(""), after: id.optional() }),
      handler: async ({ input }) => {
        const { songsPerPage } = await context.readSettings(requestsSettings);
        const found = await openSongs(context.database, foldText(input.q.trim()), input.after ?? null, songsPerPage + 1);
        return Response.json({ ok: true, songs: await withCovers(context, found.slice(0, songsPerPage), (song) => song.id), more: found.length > songsPerPage }, noStore);
      },
    }),
    defineRoute({
      method: "POST",
      path: `${manifest.apiPrefix}/request`,
      auth: { mode: "public" },
      authorize: () => true,
      botCheck: true,
      rateLimit: moduleRateLimit(manifest.id, requestsSettings, "request"),
      inputSchema: z.object({ channelId, trackId: id }),
      handler: async ({ input, request }) => {
        const [rules, sender] = await Promise.all([context.readSettings(requestsSettings), context.senderKey(request)]);
        const entry = { id: crypto.randomUUID(), channelId: input.channelId, trackId: input.trackId, sender };
        const now = Date.now();
        if (!(await addRequest(context.database, entry, rules, now))) {
          const retryAfterSeconds = await secondsToWait(context.database, entry, rules, now);
          return Response.json({ ok: false, error: { code: "NOT_NOW", message: "Try again later" }, retryAfterSeconds }, { status: 429, ...noStore });
        }
        await forgetOld(context.database, rules, now);
        return Response.json({ ok: true, queued: await playNow(context, input.channelId, entry.id) }, noStore);
      },
    }),
  ];
}

function studioRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "GET",
      path: `${manifest.apiPrefix}/waiting`,
      auth: { mode: "required" },
      authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
      rateLimit: moduleRateLimit(manifest.id, requestsSettings, "staff"),
      inputSchema: z.object({ channelId }),
      handler: async ({ input }) => {
        const rules = await context.readSettings(requestsSettings);
        const [found, show] = await Promise.all([waiting(context.database, input.channelId, rules, Date.now()), context.queue.show(input.channelId)]);
        const items = await withCovers(context, found, (item) => item.trackId);
        return Response.json({ ok: true, items, live: show !== null, desk: show === "desk", checkSeconds: rules.studioCheckSeconds }, noStore);
      },
    }),
    defineRoute({
      method: "POST",
      path: `${manifest.apiPrefix}/decide`,
      auth: { mode: "required" },
      authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
      rateLimit: moduleRateLimit(manifest.id, requestsSettings, "staff"),
      inputSchema: z.object({ channelId, id, action: z.enum(["play", "remove"]) }),
      handler: async ({ input, principal }) => {
        if (principal === null) return jsonError(401, "UNAUTHORIZED", "Authentication required");
        const claimed = await claim(context.database, input.id, input.action === "play" ? "queued" : "removed");
        // Already played or removed: the list the DJ sees is out of date, and reading it again settles that.
        if (claimed === null) return Response.json({ ok: true });
        // The request's own channel, which the person must be allowed to run.
        const allowed = hasPermission(principal, "studio:control", claimed.channelId);
        if (input.action === "remove" && allowed) return Response.json({ ok: true });
        const outcome = allowed ? await context.queue.playNext(claimed.channelId, claimed.trackId, principal.userId) : "not_yours";
        if (outcome === "ok") return Response.json({ ok: true });
        await release(context.database, input.id);
        if (outcome === "desk") return jsonError(409, "ON_THE_DESK", "Load it on a deck");
        return outcome === "not_yours"
          ? jsonError(409, "NOT_ON_AIR", "Only the DJ on air can do this")
          : jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
      },
    }),
  ];
}

function adminRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "GET",
      path: `${manifest.apiPrefix}/playlists`,
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: moduleRateLimit(manifest.id, requestsSettings, "staff"),
      inputSchema: z.object({}),
      handler: async () => Response.json({ ok: true, playlists: await playlists(context.database, (await context.readSettings(requestsSettings)).listedPlaylists) }, noStore),
    }),
    defineRoute({
      method: "PUT",
      path: `${manifest.apiPrefix}/playlists`,
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: moduleRateLimit(manifest.id, requestsSettings, "staff"),
      inputSchema: z.object({ open: z.array(id).max(PLAYLIST_BOUND) }),
      audit: () => ({ action: "settings.save", target: "module-requests" }),
      handler: async ({ input }) => {
        await saveOpenPlaylists(context.database, input.open, (await context.readSettings(requestsSettings)).listedPlaylists);
        return Response.json({ ok: true });
      },
    }),
  ];
}

export const requestsServerModule: ServerModule = {
  manifest,
  settings: requestsSettings,
  migrations: MIGRATIONS,
  routes: <TBindings>(context: ModuleContext) => [...listenerRoutes<TBindings>(context), ...studioRoutes<TBindings>(context), ...adminRoutes<TBindings>(context)],
};

export default requestsServerModule;
