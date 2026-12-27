import { z } from "zod";
import type { AutoDjAdjustment, AutoDjFill, ServerModule, ModuleApi, ModuleContext, ModuleIngest, ModuleQueue, ModuleSignals, ModuleVault } from "../modules/serverTypes";
import { activeModules } from "../modules/registry";
import { checkedMigrations, scopedContext, withoutCookie } from "./moduleAccess";
import { SqlPlayHistoryStore } from "../platform/adapters/history";
import { SqlLibraryStore } from "../platform/adapters/library/SqlLibraryStore";
import type { Migration } from "../platform/db/migrator";
import { hasPermission, sha256Hex } from "../platform/contracts";
import type { SettingsGroup } from "../platform/settings";
import type { AppServices } from "./app";
import { seal, unseal } from "../platform/adapters/storage";
import { usageGate } from "./usageGate";
import { logError } from "./http/log";
import { definedByApp, defineRoute, jsonError, type RegisteredRoute } from "./http/defineRoute";
import { routeRateLimit } from "./routes/rateLimitSeed";

/**
 * Connects the optional modules to the app (ADR 0005): their tables, settings and routes, and
 * the on/off switch. Nothing here knows any particular module.
 */

export function moduleMigrations(modules: readonly ServerModule[]): readonly Migration[] {
  return modules.flatMap((module) => checkedMigrations(module, modules));
}

async function onNow(services: AppServices, modules: readonly ServerModule[]): Promise<readonly ServerModule[]> {
  try {
    const switched = (await services.settings?.get("modules"))?.enabled ?? [];
    return activeModules(modules, switched);
  } catch {
    // Settings that cannot be read leave optional modules off.
    return [];
  }
}

async function isOn(services: AppServices, modules: readonly ServerModule[], id: string): Promise<boolean> {
  return (await onNow(services, modules)).some((module) => module.manifest.id === id);
}

/** The saved limit of a `module:<id>:<field>` scope, or null for any other scope. */
export async function moduleLimit(
  services: AppServices,
  modules: readonly ServerModule[],
  scope: string,
): Promise<{ readonly maxRequests: number; readonly windowSeconds: number } | null> {
  const [kind, id, field] = scope.split(":");
  if (kind !== "module" || field === undefined) return null;
  const group = modules.find((module) => module.manifest.id === id)?.settings;
  if (group === undefined || services.settings === undefined || services.settings === null) return null;
  const values = (await services.settings.read(group)) as Readonly<Record<string, unknown>>;
  return (values[field] as { maxRequests: number; windowSeconds: number } | undefined) ?? null;
}

/** The one channel of this version. */
const CHANNEL = "default";

function voiceFor(services: AppServices): ModuleContext["voice"] {
  const shows = services.voiceShows;
  if (shows === undefined || shows === null) return null;
  return {
    show: () => shows.currentShow(CHANNEL),
    runs: async (userId) => (await services.coordinator.getLease(CHANNEL))?.holderId === userId,
    join: async (participantId) => {
      const outcome = await shows.joinAsCaller(CHANNEL, participantId);
      return outcome.status === "joined" ? outcome.join : null;
    },
    remove: (providerId, roomRef, member) => shows.removeFrom(providerId, roomRef, member),
    setMuted: (providerId, roomRef, member, muted) => shows.setMuted(providerId, roomRef, member, muted),
  };
}

/** The app's own routes a listener needs to hear the station or a replay. Modules add theirs (`listeningPaths`). */
const LISTENING_PATHS = ["/api/timeline", "/api/now-playing", "/api/replays", "/api/replays/show", "/api/studio/sync", "/api/voice/listen", "/api/voice/heartbeat"];

/** Puts the modules' say in front of the listening routes: a refusal comes before the route, its cache included. */
export function listeningGated<TBindings>(
  services: AppServices,
  modules: readonly ServerModule[],
  routes: readonly RegisteredRoute<TBindings>[],
): readonly RegisteredRoute<TBindings>[] {
  const theirs = modules.flatMap(({ manifest, listeningPaths = [] }) => listeningPaths.filter((path) => path.startsWith(`${manifest.apiPrefix}/`)));
  const gated = new Set([...LISTENING_PATHS, ...theirs]);
  return routes.map((route) =>
    !gated.has(route.path)
      ? route
      : {
          ...route,
          dispatch: async (bindings, request, deps, ref) =>
            (await mayListen(services, modules, request)) ? route.dispatch(bindings, request, deps, ref) : jsonError(403, "FORBIDDEN", "Not available"),
        },
  );
}

/** Whether every switched-on module lets this request listen. A module that fails refuses nobody. */
async function mayListen(services: AppServices, modules: readonly ServerModule[], request: Request): Promise<boolean> {
  const context = moduleContext(services, modules);
  const answers = await Promise.all(
    (await onNow(services, modules)).map(async (module) => {
      try {
        if (!module.manifest.needs.includes("listeners.refuse")) return true;
        return (await module.mayListen?.(scopedContext(context, module, modules), withoutCookie(request))) ?? true;
      } catch (error) {
        logError("module_listen_error", error);
        return true;
      }
    }),
  );
  return answers.every(Boolean);
}

/** How the switched-on modules change the Auto-DJ's picking. A module that fails changes nothing: the music goes on. */
export async function moduleAdjustments(services: AppServices, modules: readonly ServerModule[], fill: AutoDjFill): Promise<readonly AutoDjAdjustment[]> {
  const context = moduleContext(services, modules);
  const found = await Promise.all(
    (await onNow(services, modules)).map(async (module) => {
      try {
        if (!module.manifest.needs.includes("autodj")) return null;
        return (await module.autoDj?.(scopedContext(context, module, modules), fill)) ?? null;
      } catch (error) {
        logError("module_auto_dj_error", error);
        return null;
      }
    }),
  );
  return found.filter((adjustment) => adjustment !== null);
}

/**
 * Starts the after-request work of the modules that watch this path. Each module's runner is made once, so it can
 * remember when it last looked.
 */
export function moduleBackground(services: AppServices, modules: readonly ServerModule[], queue: ModuleQueue, vault: ModuleVault): (path: string) => Promise<void> {
  const runners = new Map<string, () => Promise<void>>();
  return async (path) => {
    const due = modules.filter((module) => module.background?.paths.some((prefix) => path.startsWith(prefix)));
    if (due.length === 0) return;
    const on = new Set((await onNow(services, modules)).map((module) => module.manifest.id));
    for (const module of due) {
      const { manifest, background } = module;
      if (background === undefined || !on.has(manifest.id)) continue;
      let run = runners.get(manifest.id);
      if (run === undefined) runners.set(manifest.id, (run = background.create(scopedContext(moduleContext(services, modules, undefined, { queue, vault }), module, modules))));
      await run().catch((error: unknown) => logError("module_background_failed", error, { module: manifest.id }));
    }
  };
}

/** A context asked for outside a request has no sender to name. */
const noSender: ModuleContext["senderKey"] = () => Promise.reject(new Error("no request to take a sender from"));

/** A host that wires no running order: nothing is live and nothing can be added. */
const NO_QUEUE: ModuleQueue = { show: () => Promise.resolve(null), append: () => Promise.resolve(false), playNext: () => Promise.resolve("unavailable"), change: () => Promise.resolve("unavailable") };

const NO_COVERS: ModuleContext["coverUrls"] = () => Promise.resolve(new Map());

/** Seals with the server's secret. Without one nobody can sign in, so nothing secret can be handed in either. */
export const vaultOf = (secret: string | null): ModuleVault => ({
  seal: (value) => (secret === null ? Promise.reject(new Error("no server secret to seal with")) : seal(secret, value)),
  unseal: (sealed) => (secret === null ? Promise.resolve(null) : unseal(secret, sealed)),
});

const NO_API: ModuleApi = { account: () => Promise.resolve(null), call: () => Promise.resolve({ status: 503, body: null }), record: () => Promise.resolve() };

const unwired = () => Promise.reject(new Error("this host wires no way to add music"));
const NO_INGEST: ModuleIngest = { isAdmin: unwired, record: unwired, isLocalAccount: unwired, limits: unwired, start: unwired, finish: unwired, playlists: unwired, createPlaylist: unwired, addTracks: unwired };

/** What the app wires to a module's routes beyond its own services. */
export interface ModuleHost {
  readonly queue?: ModuleQueue;
  readonly coverUrls?: ModuleContext["coverUrls"];
  readonly ingest?: ModuleIngest;
  readonly vault?: ModuleVault;
  readonly app?: ModuleApi;
  /** Takes these tracks out of what is about to play. */
  readonly dropFromTimeline?: (trackIds: readonly string[]) => Promise<void>;
}

export function moduleContext(services: AppServices, modules: readonly ServerModule[], senderKey = noSender, host: ModuleHost = {}): ModuleContext {
  const { queue = NO_QUEUE, coverUrls = NO_COVERS, ingest = NO_INGEST, vault = vaultOf(null), app = NO_API, dropFromTimeline } = host;
  const library = new SqlLibraryStore(services.usage.database);
  const history = new SqlPlayHistoryStore(services.usage.database);
  const context: ModuleContext = {
    fetchPublic: services.publicFetch ?? ((url, init) => fetch(url, init)),
    senderKey,
    voice: voiceFor(services),
    describeTracks: async (ids) => {
      if (ids.length === 0) return new Map();
      const { rows } = await services.usage.database.query<{ id: string; title: string; artist: string }>(
        `SELECT id, title, artist FROM tracks WHERE id IN (${ids.map(() => "?").join(", ")})`,
        ids,
      );
      return new Map(rows.map((row) => [row.id, { title: row.title, artist: row.artist }]));
    },
    passwordStamp: async (userId) => {
      const { rows } = await services.usage.database.query<{ hash: string }>("SELECT password_hash AS hash FROM users WHERE id = ?", [userId]);
      return rows[0] === undefined ? null : sha256Hex(rows[0].hash);
    },
    describeUser: async (id) => {
      const { rows } = await services.usage.database.query<{ username: string }>("SELECT username FROM users WHERE id = ?", [id]);
      return rows[0]?.username ?? null;
    },
    describeReplay: async (id) => {
      const { rows } = await services.usage.database.query<{ title: string }>("SELECT title FROM replays WHERE id = ?", [id]);
      return rows[0]?.title ?? null;
    },
    queue,
    vault,
    coverUrls,
    app,
    ingest,
    library: {
      tracks: (ids) => library.brief(ids),
      setBlocked: async (id, blocked) => {
        if (!(await library.setBlocked(id, blocked))) return false;
        if (blocked) await dropFromTimeline?.([id]).catch((error: unknown) => logError("module_drop_error", error));
        return true;
      },
    },
    writeSettings: async (group, value) => {
      if (services.settings === undefined || services.settings === null) throw new Error("settings are unavailable");
      await services.settings.write(group, value);
    },
    played: (channelId, fromUtcMs, beforeUtcMs, limit) => history.list({ channelId, includeJingles: false, fromUtcMs, beforeUtcMs, limit }),
    database: services.usage.database,
    readSettings: <T>(group: SettingsGroup<T>) => (services.settings === undefined || services.settings === null ? Promise.resolve(group.defaults) : services.settings.read(group)),
    busy: usageGate(services.usage),
    activeModules: async () => (await onNow(services, modules)).map((module) => module.manifest.id),
    signals: async () => {
      const offered = (await onNow(services, modules)).map((module) => module.signals?.(scopedContext(context, module, modules)));
      return Object.assign({}, ...offered) as ModuleSignals;
    },
  };
  return context;
}

const unavailable = (): Response => jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");

/** Admin read and save of one module's settings. They work while the module is off, so it can be set up first. */
function settingsRoutes<TBindings>(services: AppServices, id: string, group: SettingsGroup<object>): readonly RegisteredRoute<TBindings>[] {
  if (group.key !== `module-${id}`) throw new Error(`Module ${id} must name its settings module-${id}`);
  const path = `/api/admin/settings/module-${id}` as const;
  let fields: unknown = null;
  return [
    defineRoute({
      method: "GET",
      path,
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.settings.read"),
      inputSchema: z.object({}),
      handler: async () => {
        if (services.settings === undefined || services.settings === null) return unavailable();
        // `form` is what the shared settings form draws itself from.
        fields ??= z.toJSONSchema(group.schema as z.ZodType<unknown>, { unrepresentable: "any" }).properties ?? {};
        const form = { key: group.key, fields, defaults: group.defaults };
        return Response.json({ ok: true, settings: await services.settings.read(group), form });
      },
    }),
    defineRoute({
      method: "PUT",
      path,
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.settings.write"),
      inputSchema: group.schema,
      audit: () => ({ action: "settings.save", target: group.key }),
      handler: async ({ input }) => {
        if (services.settings === undefined || services.settings === null) return unavailable();
        await services.settings.write(group, input);
        return Response.json({ ok: true });
      },
    }),
  ];
}

/** The only addresses outside its own prefix that a module may answer: the ones a standard fixes. */
const OUTSIDE = /^(\/mcp|\/\.well-known\/oauth-[a-z-]+(\/mcp)?)$/;

/**
 * The module's own routes, each behind the switch. A path outside what it may answer stops the start. The module's
 * code is given a stand-in for the host's bindings (which hold its secrets), a request without the sign-in cookie,
 * and may set no cookie.
 */
function ownRoutes<TBindings>(services: AppServices, modules: readonly ServerModule[], module: ServerModule, full: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  const { id, apiPrefix } = module.manifest;
  const outside = new Set(module.outside?.filter((path) => OUTSIDE.test(path)));
  const hidden = new WeakMap<object, unknown>();
  const standIn = (bindings: TBindings): TBindings => {
    const token = Object.freeze({});
    hidden.set(token, bindings);
    return token as TBindings;
  };
  const scoped = scopedContext(full, module, modules);
  // `app.call` is the one thing that needs the real bindings: the stand-in is swapped back on the way in.
  const context: ModuleContext = { ...scoped, app: { ...scoped.app, call: (token, actor, request) => scoped.app.call(hidden.get(token as object), actor, request) } };
  return (module.routes?.<TBindings>(context) ?? []).map((route) => {
    if (!definedByApp(route)) throw new Error(`Module ${id} has a route not made with defineRoute`);
    if (!route.path.startsWith(`${apiPrefix}/`) && !outside.has(route.path)) throw new Error(`Module ${id} has a route outside ${apiPrefix}: ${route.path}`);
    const { dispatch, path, method, auth, rateLimit, admits, noDatabase } = route;
    return {
      method, path, auth, rateLimit, admits,
      ...(noDatabase === undefined ? {} : { noDatabase }),
      dispatch: async (bindings, request, deps, ref) => {
        if (!(await isOn(services, modules, id))) return jsonError(404, "NOT_FOUND", "Not found");
        const answer = await dispatch(bindings, request, deps, ref, () => ({ bindings: standIn(bindings), request: withoutCookie(request) }));
        if (!answer.headers.has("set-cookie")) return answer;
        const headers = new Headers(answer.headers);
        headers.delete("set-cookie");
        return new Response(answer.body, { status: answer.status, headers });
      },
    };
  });
}

/** Every route the modules add to the app. */
export function createModuleRoutes<TBindings>(services: AppServices, modules: readonly ServerModule[], senderKey: ModuleContext["senderKey"], host: ModuleHost = {}): readonly RegisteredRoute<TBindings>[] {
  const context = moduleContext(services, modules, senderKey, host);
  return modules.flatMap((module) => [
    ...(module.settings === undefined ? [] : settingsRoutes<TBindings>(services, module.manifest.id, module.settings)),
    ...ownRoutes<TBindings>(services, modules, module, context),
  ]);
}
