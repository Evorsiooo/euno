import { z } from "zod";
import { hasPermission } from "../../platform/contracts";
import { SERVER_GROUP, SETTINGS_GROUPS, SETTINGS_GROUP_KEYS, presetsOf, publicCacheControl, type SettingsGroup, type SettingsGroupKey, type SettingsOf } from "../../platform/settings";
import type { ImageRouteServices, ImageRuntime } from "./images";
import { STATION_LOGO_OWNERS } from "../../core";
import { routeRateLimit } from "./rateLimitSeed";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";

/** What the settings routes (and the routes that read a setting) need, supplied by the host entry. */
export interface SettingsRuntime {
  get<K extends SettingsGroupKey>(key: K): Promise<SettingsOf<K>>;
  getAll(): Promise<{ readonly [K in SettingsGroupKey]: SettingsOf<K> }>;
  save<K extends SettingsGroupKey>(key: K, input: unknown): Promise<SettingsOf<K>>;
  /** A group that is not built in: an optional module's own settings. */
  read<T>(group: SettingsGroup<T>): Promise<T>;
  write<T>(group: SettingsGroup<T>, input: unknown): Promise<T>;
  /** Forgets what is remembered, after something else changed the database. */
  invalidate?(): void;
}

export interface SettingsRouteServices<TBindings> {
  readonly resolveSettings?: (bindings: TBindings) => SettingsRuntime | null;
}

/** Groups the Library screen needs to prepare and upload tracks, so whoever may change the Library may read them. */
const LIBRARY_READS: readonly SettingsGroupKey[] = ["prepare", "library", "playlists"];

/**
 * Admin settings, one pair of routes per group (site admins only, apart from reading `LIBRARY_READS`):
 * `GET /api/admin/settings/<group>` shows the group, `PUT` replaces all of it.
 * A value outside its safety bounds gets the same generic 400 as any bad input.
 */
function createGroupRoutes<TBindings>(
  key: SettingsGroupKey,
  services?: SettingsRouteServices<TBindings>,
): readonly RegisteredRoute<TBindings>[] {
  const path = `/api/admin/settings/${key}` as const;
  const unavailable = (): Response => jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
  return [
    defineRoute({
      method: "GET",
      path,
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, LIBRARY_READS.includes(key) ? "library:write" : "admin:danger"),
      rateLimit: routeRateLimit("admin.settings.read"),
      inputSchema: z.object({}),
      handler: async ({ bindings }) => {
        const settings = services?.resolveSettings?.(bindings) ?? null;
        return settings === null ? unavailable() : Response.json({ ok: true, settings: await settings.get(key) });
      },
    }),
    defineRoute({
      method: "PUT",
      path,
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.settings.write"),
      inputSchema: SETTINGS_GROUPS[key].schema as z.ZodType<unknown>,
      audit: () => ({ action: "settings.save", target: key }),
      handler: async ({ bindings, input }) => {
        const settings = services?.resolveSettings?.(bindings) ?? null;
        if (settings === null) {
          return unavailable();
        }
        await settings.save(key, input);
        return Response.json({ ok: true });
      },
    }),
  ];
}

/**
 * `GET /api/admin/settings-form`: what each group holds (field kinds, ranges, seed defaults and ready-made choices), so the Advanced and
 * Studio defaults pages can draw their forms without knowing any number themselves. It carries no saved values.
 */
function createFormRoute<TBindings>(): RegisteredRoute<TBindings> {
  // The groups are fixed at build time, so they are described once: it costs too much CPU to redo on each request.
  let described: unknown = null;
  const describe = () =>
    SETTINGS_GROUP_KEYS.map((key) => {
      const schema = z.toJSONSchema(SETTINGS_GROUPS[key].schema as z.ZodType<unknown>, { unrepresentable: "any" });
      return { key, fields: schema.properties ?? {}, defaults: SETTINGS_GROUPS[key].defaults, presets: presetsOf(key) };
    });
  return defineRoute({
    method: "GET",
    path: "/api/admin/settings-form",
    auth: { mode: "required" },
    authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
    rateLimit: routeRateLimit("admin.settings.read"),
    inputSchema: z.object({}),
    handler: () => {
      described ??= describe();
      return Promise.resolve(Response.json({ ok: true, groups: described }));
    },
  });
}

/** The addresses of the station's logos, null where there is none. A failure to read them only leaves the logos out. */
async function logosOf(images: ImageRuntime | null): Promise<Readonly<Record<string, string | null>>> {
  let urls: ReadonlyMap<string, string> | undefined;
  try {
    urls = await images?.urls("station_logo", Object.values(STATION_LOGO_OWNERS));
  } catch {
    urls = undefined;
  }
  return Object.fromEntries(Object.entries(STATION_LOGO_OWNERS).map(([name, owner]) => [name, urls?.get(owner) ?? null]));
}

/**
 * `GET /api/station-settings`: the values the browser needs to play and mix (playback, drift,
 * device tiers, transitions, loudness, voice bed, clocks, studio limits). Public and cacheable,
 * it holds no secrets and no admin-only values. Without a settings service it answers 503.
 */
function createPublicRoute<TBindings>(services?: SettingsRouteServices<TBindings> & ImageRouteServices<TBindings>): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "GET",
    path: "/api/station-settings",
    auth: { mode: "public" },
    authorize: () => true,
    rateLimit: { mode: "cacheable-read", cacheControl: publicCacheControl(SERVER_GROUP.defaults) },
    inputSchema: z.object({}),
    handler: async ({ bindings }) => {
      const settings = services?.resolveSettings?.(bindings) ?? null;
      if (settings === null) {
        return jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
      }
      const all = await settings.getAll();
      const server = all.server;
      const pub = Object.fromEntries(SETTINGS_GROUP_KEYS.filter((k) => SETTINGS_GROUPS[k].audience === "public").map((k) => [k, all[k]]));
      const logos = await logosOf(services?.resolveImages?.(bindings) ?? null);
      return Response.json(
        { ok: true, settings: pub, ...logos },
        {
          headers: { "cache-control": publicCacheControl(server) },
        },
      );
    },
  });
}

export function createSettingsRoutes<TBindings>(services?: SettingsRouteServices<TBindings> & ImageRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  return [...SETTINGS_GROUP_KEYS.flatMap((key) => createGroupRoutes(key, services)), createFormRoute<TBindings>(), createPublicRoute(services)];
}
