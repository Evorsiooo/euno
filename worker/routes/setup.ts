import { z } from "zod";
import { hasPermission } from "../../platform/contracts";
import { defineRoute, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";
import { DEFAULT_STATION_NAME } from "../../core";
import type { AccountRouteServices } from "./accounts";
import type { StudioLeaseRouteServices } from "./studioLease";

import type { StorageAdminRuntime, StorageRouteServices } from "./storage";
import type { LibraryRouteServices, LibraryRuntime } from "./library";
import type { PlaylistRouteServices, PlaylistRuntime } from "./playlists";
import type { SettingsRouteServices, SettingsRuntime } from "./settings";
import type { UsageAdminServices, UsageRouteServices } from "./usage";

/** What the checks may read. Later steps add what their own items need. */
/** Whether a channel has ever gone on air, and whether its latest show is still marked live. */
export interface StationBroadcast {
  broadcast(channelId: string): Promise<"never" | "ended" | "live">;
}

export interface SetupDeps {
  readonly usage: UsageAdminServices | null;
  readonly settings: SettingsRuntime | null;
  readonly library: LibraryRuntime | null;
  readonly playlists: PlaylistRuntime | null;
  readonly storage: StorageAdminRuntime | null;
  readonly studio: StationBroadcast | null;
}

/** The one channel a station has today. */
const DEFAULT_CHANNEL = "default";

/**
 * The first-run checklist of the Admin Overview (ux-spec 5). Each item re-checks itself from real data on every
 * read, so it cannot get out of step with the station. A later step adds its item here and a label in the screen
 * (`app/features/setup/model/items.ts`); an id the screen does not know is left out of its list.
 * The order here is the order shown.
 */
export const SETUP_ITEMS: readonly { readonly id: string; readonly done: (deps: SetupDeps) => Promise<boolean> }[] = [
  // Reaching this route needs a signed-in admin, so the account exists.
  { id: "admin", done: async () => true },
  {
    // Limits count as chosen once the admin saved anything on the Limits and usage page or applied a preset.
    id: "limits",
    done: async ({ usage }) => {
      if (usage === null) return false;
      const [settings, limits] = await Promise.all([usage.settingsStore.loadSettings(), usage.settingsStore.listLimits()]);
      return settings !== null || limits.length > 0;
    },
  },
  // Uploads need a storage that is switched on and whose key can be read.
  { id: "storage", done: async ({ storage }) => storage !== null && (await storage.list()).some((target) => target.enabled && target.usable) },
  {
    // The name counts as chosen once it is anything but the name a fresh station starts with.
    id: "branding",
    done: async ({ settings }) => settings !== null && (await settings.get("station")).name !== DEFAULT_STATION_NAME,
  },
  // A track is only in the Library once it was uploaded and prepared.
  { id: "tracks", done: async ({ library }) => library !== null && (await library.list({})).tracks.length > 0 },
  {
    // An empty fallback would not keep the station on air, so it has to hold a track.
    id: "fallback",
    done: async ({ playlists }) => playlists !== null && (await playlists.list()).playlists.some((p) => p.mode === "fallback" && p.trackCount > 0),
  },
  // A test broadcast is a real, short one: any live show counts, whether or not shows are recorded.
  { id: "broadcast", done: async ({ studio }) => studio !== null && (await studio.broadcast(DEFAULT_CHANNEL)) !== "never" },
];

export type SetupRouteServices<TBindings> = UsageRouteServices<TBindings> &
  SettingsRouteServices<TBindings> &
  LibraryRouteServices<TBindings> &
  PlaylistRouteServices<TBindings> &
  StorageRouteServices<TBindings> &
  AccountRouteServices<TBindings> &
  Pick<StudioLeaseRouteServices<TBindings>, "resolveCoordinator"> & {
    readonly resolveStationBroadcast?: (bindings: TBindings) => StationBroadcast | null;
  };

function depsOf<TBindings>(services: SetupRouteServices<TBindings>, bindings: TBindings): SetupDeps {
  const from = <T>(resolve: ((bindings: TBindings) => T | null) | undefined): T | null => resolve?.(bindings) ?? null;
  return {
    usage: from(services.resolveUsageAdmin),
    settings: from(services.resolveSettings),
    library: from(services.resolveLibrary),
    playlists: from(services.resolvePlaylists),
    storage: from(services.resolveStorageAdmin),
    studio: from(services.resolveStationBroadcast),
  };
}

/** One step, checked. A check that fails leaves only its own step unknown (`null`). */
async function checked(item: (typeof SETUP_ITEMS)[number], deps: SetupDeps): Promise<{ readonly id: string; readonly done: boolean | null }> {
  try {
    return { id: item.id, done: await item.done(deps) };
  } catch (error) {
    console.error(JSON.stringify({ event: "setup_check_failed", item: item.id, error: error instanceof Error ? error.message : "unknown_error" }));
    return { id: item.id, done: null };
  }
}

async function leaseHolder<TBindings>(services: SetupRouteServices<TBindings>, bindings: TBindings): Promise<string | null> {
  const lease = await services.resolveCoordinator?.(bindings)?.getLease(DEFAULT_CHANNEL);
  if (lease === null || lease === undefined) return null;
  return (await services.resolveAccounts?.(bindings)?.service.describeAccount(lease.holderId))?.username ?? null;
}

/** The username of whoever is live, or null when nobody is. */
async function liveHostName<TBindings>(services: SetupRouteServices<TBindings> | undefined, bindings: TBindings): Promise<string | null> {
  const studio = services?.resolveStationBroadcast?.(bindings);
  if (services === undefined || studio === null || studio === undefined) return null;
  return (await studio.broadcast(DEFAULT_CHANNEL)) === "live" ? leaseHolder(services, bindings) : null;
}

/** `GET /api/admin/on-air`: who is live, for the Overview. */
function onAirRoute<TBindings>(services?: SetupRouteServices<TBindings>): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "GET",
    path: "/api/admin/on-air",
    auth: { mode: "required" },
    authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
    rateLimit: routeRateLimit("admin.setup.read"),
    inputSchema: z.object({}),
    handler: async ({ bindings }) => Response.json({ ok: true, hostName: await liveHostName(services, bindings) }),
  });
}

/** `GET /api/admin/setup`: which first-run steps are done. Site-wide admins only, never cached. */
export function createSetupRoutes<TBindings>(services?: SetupRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  return [
    onAirRoute(services),
    defineRoute({
      method: "GET",
      path: "/api/admin/setup",
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.setup.read"),
      inputSchema: z.object({}),
      handler: async ({ bindings }) => {
        const deps = depsOf(services ?? {}, bindings);
        const items = await Promise.all(SETUP_ITEMS.map((item) => checked(item, deps)));
        return Response.json({ ok: true, items }, { headers: { "cache-control": "no-store" } });
      },
    }),
  ];
}
