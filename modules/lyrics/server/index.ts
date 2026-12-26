import { z } from "zod";
import { hasPermission } from "../../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../../../worker/http/defineRoute";
import { logError } from "../../../worker/http/log";
import { moduleRateLimit, type ModuleContext, type ServerModule } from "../../serverTypes";
import { lyricsManifest as manifest } from "../manifest";
import { readLyrics, type LyricLine } from "../parse";
import type { LyricsProvider } from "../provider";
import { lrclibProvider } from "./lrclib";
import { lyricsSettings } from "./settings";
import { claimLookup, forget, MIGRATIONS, read, save, saveLookup, onAir, song, type StoredLyrics } from "./store";

const DAY_MS = 86_400_000;

const trackId = z.string().min(1).max(128);
const noStore = { headers: { "cache-control": "no-store" } };

/** Asks the lyrics source about a song with nothing stored, at most one caller at a time. */
async function lookUp(context: ModuleContext, provider: LyricsProvider, id: string, stored: StoredLyrics | null): Promise<readonly LyricLine[]> {
  const rules = await context.readSettings(lyricsSettings);
  const now = Date.now();
  if (!rules.useLrclib || (stored !== null && stored.retryAtUtcMs > now)) return [];
  const query = (await onAir(context.database, id)) ? await song(context.database, id) : null;
  if (query === null || (await context.busy({ "db.rows_written": 2 }))) return [];
  if (!(await claimLookup(context.database, id, now, now + rules.retryFailedMinutes * 60_000))) return [];
  try {
    const lines = await provider.find(query, rules.lookupTimeoutSeconds * 1_000);
    await saveLookup(context.database, id, lines, now + rules.retryMissingDays * DAY_MS);
    return lines;
  } catch (error) {
    // The claim holds the next try back.
    logError("lyrics_lookup_failed", error);
    return [];
  }
}

function listenerRoute<TBindings>(context: ModuleContext, provider: LyricsProvider): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "GET",
    path: `${manifest.apiPrefix}/words`,
    auth: { mode: "public" },
    authorize: () => true,
    rateLimit: { mode: "cacheable-read", cacheControl: `public, max-age=${lyricsSettings.defaults.cacheSeconds}`, cacheKeyParams: ["trackId"] },
    inputSchema: z.object({ trackId }),
    handler: async ({ input }) => {
      const stored = await read(context.database, input.trackId);
      const known = stored !== null && stored.source !== "none";
      const lines = known ? stored.lines : await lookUp(context, provider, input.trackId, stored);
      // The words of a jingle or a taken-down song are never shown, even ones stored before it became one.
      const shown = lines.length > 0 && !(await onAir(context.database, input.trackId)) ? [] : lines;
      // "No words" is not kept by browsers or caches: another request may still be asking for them.
      const { cacheSeconds } = await context.readSettings(lyricsSettings);
      const keep = shown.length === 0 || cacheSeconds === 0 ? noStore : { headers: { "cache-control": `public, max-age=${cacheSeconds}` } };
      return Response.json({ ok: true, lines: shown }, keep);
    },
  });
}

function adminRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  const path = `${manifest.apiPrefix}/track` as const;
  const rateLimit = moduleRateLimit(manifest.id, lyricsSettings, "staff");
  return [
    defineRoute({
      method: "GET",
      path,
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "library:write"),
      rateLimit,
      inputSchema: z.object({ trackId }),
      handler: async ({ input }) => {
        const stored = await read(context.database, input.trackId);
        return Response.json({ ok: true, source: stored?.source ?? "none", lines: stored?.lines ?? [] }, noStore);
      },
    }),
    defineRoute({
      method: "PUT",
      path,
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "library:write"),
      rateLimit,
      inputSchema: z.object({ trackId, text: z.string().min(1).max(500_000) }),
      audit: () => ({ action: "module.change", target: "a track's lyrics" }),
      handler: async ({ input }) => {
        const { maxCharacters } = await context.readSettings(lyricsSettings);
        const lines = input.text.length > maxCharacters ? [] : readLyrics(input.text);
        if (lines.length === 0) return jsonError(400, "INVALID_INPUT", "Invalid request parameters");
        if ((await song(context.database, input.trackId)) === null) return jsonError(404, "NOT_FOUND", "Not found");
        await save(context.database, input.trackId, "file", lines);
        return Response.json({ ok: true, source: "file", lines }, noStore);
      },
    }),
    defineRoute({
      method: "POST",
      path: `${path}/remove`,
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "library:write"),
      rateLimit,
      /** `lookAgain` forgets the entry, so the lyrics source is asked afresh. Without it the track stays with no words. */
      inputSchema: z.object({ trackId, lookAgain: z.boolean() }),
      audit: () => ({ action: "module.change", target: "a track's lyrics" }),
      handler: async ({ input }) => {
        if (input.lookAgain) await forget(context.database, input.trackId);
        else await save(context.database, input.trackId, "off", []);
        return Response.json({ ok: true });
      },
    }),
  ];
}

/** `source` is given the module's own way to connect, which reaches only what the manifest lists. */
export function createLyricsModule(source: (fetcher: ModuleContext["fetchPublic"]) => LyricsProvider): ServerModule {
  return {
    manifest,
    settings: lyricsSettings,
    migrations: MIGRATIONS,
    routes: <TBindings>(context: ModuleContext) => [listenerRoute<TBindings>(context, source(context.fetchPublic)), ...adminRoutes<TBindings>(context)],
  };
}

export const lyricsServerModule = createLyricsModule(lrclibProvider);

export default lyricsServerModule;
