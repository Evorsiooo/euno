import { z } from "zod";
import { hasPermission, PLAYLIST_MODES } from "../../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../../../worker/http/defineRoute";
import { finishSchema, startSchema } from "../../../worker/http/uploadSchemas";
import { moduleRateLimit, type ModuleContext, type ServerModule } from "../../serverTypes";
import { importersManifest as manifest } from "../manifest";
import { createKey, deleteKey, listKeys, markUsed, MIGRATIONS, ownerOf, type KeyOwner } from "./keys";
import { importersSettings } from "./settings";

const id = z.string().regex(/^[0-9a-f-]{36}$/);
const playlistSchema = z
  .object({ name: z.string().max(5_000), mode: z.enum(PLAYLIST_MODES), interval: z.number().int().nullable(), weight: z.number().int(), jingleMode: z.boolean(), enabled: z.boolean() })
  .strict();
const tracksSchema = z.object({ id, trackIds: z.array(id).min(1).max(500) }).strict();

const answer = (body: object, status = 200): Response => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const unavailable = (): Response => jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
const invalid = (): Response => jsonError(400, "INVALID_INPUT", "Invalid request parameters");

/** The key's owner when the key works, else null. A local account that stopped being an admin takes its keys with it. */
async function usableKey(context: ModuleContext, request: Request): Promise<KeyOwner | null> {
  const owner = await ownerOf(context.database, request);
  if (owner === null || (owner.localAccount && !(await context.ingest.isAdmin(owner.userId)))) return null;
  const { lastUsedUpdateMinutes } = await context.readSettings(importersSettings);
  const now = Date.now();
  if (owner.lastUsedAtUtcMs === null || now - owner.lastUsedAtUtcMs >= lastUsedUpdateMinutes * 60_000) await markUsed(context.database, owner.id, now);
  return owner;
}

/** Asked again in a handler for the key that let the request in. */
const keyOwner = (context: ModuleContext) => async (request: Request) => (await ownerOf(context.database, request)) ?? { userId: "", name: "" };

/**
 * The upload service (ADR 0002, decision 4): what a program other than the Library screen calls to add music,
 * with an access key instead of a sign-in. It follows the same rules as the screen, because it runs the same code.
 */
function uploadRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  const base = `${manifest.apiPrefix}/v1` as const;
  const limit = () => moduleRateLimit(manifest.id, importersSettings, "upload");
  const allowed = async ({ request }: { request: Request }) => (await usableKey(context, request)) !== null;
  const ownerFor = keyOwner(context);
  return [
    defineRoute({
      method: "GET",
      path: `${base}/limits`,
      auth: { mode: "public" },
      authorize: allowed,
      rateLimit: limit(),
      inputSchema: z.object({}),
      handler: async () => answer({ ok: true, ...(await context.ingest.limits()) }),
    }),
    defineRoute({
      method: "POST",
      path: `${base}/upload/start`,
      auth: { mode: "public" },
      authorize: allowed,
      rateLimit: limit(),
      inputSchema: startSchema,
      handler: async ({ input, request }) => {
        if (input.files.length > (await context.ingest.limits()).maxFilesPerRequest) return invalid();
        const files = await context.ingest.start((await ownerFor(request)).userId, input.files);
        return files === null ? unavailable() : answer({ ok: true, files });
      },
    }),
    defineRoute({
      method: "POST",
      path: `${base}/upload/finish`,
      auth: { mode: "public" },
      authorize: allowed,
      rateLimit: limit(),
      inputSchema: finishSchema,
      handler: async ({ input, request }) => {
        if (input.items.length > (await context.ingest.limits()).maxFilesPerRequest) return invalid();
        const owner = await ownerFor(request);
        const items = await context.ingest.finish(owner.userId, input.items);
        if (items === null) return unavailable();
        if (items.some((item) => item.status === "added")) await context.ingest.record(owner.userId, "ingest.upload_finish", owner.name);
        return answer({ ok: true, items });
      },
    }),
    ...playlistRoutes<TBindings>(context, base, allowed),
  ];
}

function playlistRoutes<TBindings>(context: ModuleContext, base: `/${string}`, allowed: (ctx: { request: Request }) => Promise<boolean>): readonly RegisteredRoute<TBindings>[] {
  const ownerFor = keyOwner(context);
  const limit = () => moduleRateLimit(manifest.id, importersSettings, "upload");
  const refused = { invalid: 400, not_found: 404, limit: 409, fallback_taken: 409 } as const;
  return [
    defineRoute({
      method: "GET",
      path: `${base}/playlists`,
      auth: { mode: "public" },
      authorize: allowed,
      rateLimit: limit(),
      inputSchema: z.object({}),
      handler: async () => answer({ ok: true, playlists: await context.ingest.playlists() }),
    }),
    defineRoute({
      method: "POST",
      path: `${base}/playlists`,
      auth: { mode: "public" },
      authorize: allowed,
      rateLimit: limit(),
      inputSchema: playlistSchema,
      handler: async ({ input, request }) => {
        const made = await context.ingest.createPlaylist(input);
        if (made.result !== "done") return answer({ ok: false }, refused[made.result]);
        const owner = await ownerFor(request);
        await context.ingest.record(owner.userId, "ingest.playlist_save", owner.name);
        return answer({ ok: true, id: made.id });
      },
    }),
    defineRoute({
      method: "POST",
      path: `${base}/playlists/tracks`,
      auth: { mode: "public" },
      authorize: allowed,
      rateLimit: limit(),
      inputSchema: tracksSchema,
      handler: async ({ input, request }) => {
        const added = await context.ingest.addTracks(input.id, input.trackIds);
        if (added.result !== "done") return answer({ ok: false }, refused[added.result]);
        const owner = await ownerFor(request);
        await context.ingest.record(owner.userId, "ingest.playlist_tracks", owner.name);
        return answer({ ok: true, added: added.added });
      },
    }),
  ];
}

function keyRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  const path = `${manifest.apiPrefix}/keys` as const;
  // A key is a standing credential that outlives the session that made it: an admin's to give out, not anyone's who may edit the Library.
  const admin = ({ principal }: { principal: Parameters<typeof hasPermission>[0] }) => hasPermission(principal, "admin:danger");
  const limit = () => moduleRateLimit(manifest.id, importersSettings, "staff");
  return [
    defineRoute({
      method: "GET",
      path,
      auth: { mode: "required" },
      authorize: admin,
      rateLimit: limit(),
      inputSchema: z.object({}),
      handler: async () => answer({ ok: true, keys: await listKeys(context.database) }),
    }),
    defineRoute({
      method: "POST",
      path,
      auth: { mode: "required" },
      authorize: admin,
      rateLimit: limit(),
      inputSchema: z.object({ name: z.string().trim().min(1).max(100) }).strict(),
      audit: ({ input }) => ({ action: "ingest.key_create", target: input.name }),
      handler: async ({ principal, input }) => {
        if (principal === null) return unavailable();
        const { maxKeys } = await context.readSettings(importersSettings);
        const localAccount = await context.ingest.isLocalAccount(principal.userId);
        const key = await createKey(context.database, { name: input.name, userId: principal.userId, localAccount }, maxKeys, Date.now());
        return key === null ? jsonError(409, "LIMIT_REACHED", "Limit reached") : answer({ ok: true, key });
      },
    }),
    defineRoute({
      method: "POST",
      path: `${path}/delete`,
      auth: { mode: "required" },
      authorize: admin,
      rateLimit: limit(),
      inputSchema: z.object({ id }).strict(),
      audit: ({ input }) => ({ action: "ingest.key_delete", target: input.id }),
      handler: async ({ input }) => {
        await deleteKey(context.database, input.id);
        return answer({ ok: true });
      },
    }),
  ];
}

export const importersServerModule: ServerModule = {
  manifest,
  migrations: MIGRATIONS,
  settings: importersSettings,
  routes: <TBindings,>(context: ModuleContext) => [...keyRoutes<TBindings>(context), ...uploadRoutes<TBindings>(context)],
};

export default importersServerModule;
