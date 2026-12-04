import { z } from "zod";
import { hasPermission } from "../../platform/contracts";
import { SERVER_GROUP, SETTINGS_GROUPS, SETTINGS_GROUP_KEYS, publicCacheControl, type SettingsGroupKey, type SettingsOf } from "../../platform/settings";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";

/** What the settings routes (and the routes that read a setting) need, supplied by the host entry. */
export interface SettingsRuntime {
  get<K extends SettingsGroupKey>(key: K): Promise<SettingsOf<K>>;
  getAll(): Promise<{ readonly [K in SettingsGroupKey]: SettingsOf<K> }>;
  save<K extends SettingsGroupKey>(key: K, input: unknown): Promise<SettingsOf<K>>;
}

export interface SettingsRouteServices<TBindings> {
  readonly resolveSettings?: (bindings: TBindings) => SettingsRuntime | null;
}

const RATE_SEED = { maxRequests: 60, windowSeconds: 60 } as const;

/**
 * Admin settings, one pair of routes per group (site admins only):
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
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: { mode: "coordinator", scope: "admin.settings.read", ...RATE_SEED },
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
      rateLimit: { mode: "coordinator", scope: "admin.settings.write", ...RATE_SEED },
      inputSchema: SETTINGS_GROUPS[key].schema as z.ZodType<unknown>,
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
 * `GET /api/station-settings`: the values the browser needs to play and mix (playback, drift,
 * device tiers, transitions, loudness, voice bed, clocks, studio limits). Public and cacheable,
 * it holds no secrets and no admin-only values. Without a settings service it answers 503.
 */
function createPublicRoute<TBindings>(services?: SettingsRouteServices<TBindings>): RegisteredRoute<TBindings> {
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
      return Response.json(
        { ok: true, settings: pub },
        {
          headers: { "cache-control": publicCacheControl(server) },
        },
      );
    },
  });
}

export function createSettingsRoutes<TBindings>(services?: SettingsRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  return [...SETTINGS_GROUP_KEYS.flatMap((key) => createGroupRoutes(key, services)), createPublicRoute(services)];
}
