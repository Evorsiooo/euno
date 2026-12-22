import { z } from "zod";
import { hasPermission } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";
import { DEFAULT_STATION_NAME } from "../../core";
import type { LibraryRouteServices, LibraryRuntime } from "./library";
import type { PlaylistRouteServices, PlaylistRuntime } from "./playlists";
import type { SettingsRouteServices, SettingsRuntime } from "./settings";
import type { UsageAdminServices, UsageRouteServices } from "./usage";

/** What the checks may read. Later steps add what their own items need. */
export interface SetupDeps {
  readonly usage: UsageAdminServices | null;
  readonly settings: SettingsRuntime | null;
  readonly library: LibraryRuntime | null;
  readonly playlists: PlaylistRuntime | null;
}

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
];

type SetupRouteServices<TBindings> = UsageRouteServices<TBindings> & SettingsRouteServices<TBindings> & LibraryRouteServices<TBindings> & PlaylistRouteServices<TBindings>;

function depsOf<TBindings>(services: SetupRouteServices<TBindings>, bindings: TBindings): SetupDeps {
  const from = <T>(resolve: ((bindings: TBindings) => T | null) | undefined): T | null => resolve?.(bindings) ?? null;
  return { usage: from(services.resolveUsageAdmin), settings: from(services.resolveSettings), library: from(services.resolveLibrary), playlists: from(services.resolvePlaylists) };
}

/** `GET /api/admin/setup`: which first-run steps are done. Site-wide admins only, never cached. */
export function createSetupRoutes<TBindings>(services?: SetupRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "GET",
      path: "/api/admin/setup",
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.setup.read"),
      inputSchema: z.object({}),
      handler: async ({ bindings }) => {
        const deps = depsOf(services ?? {}, bindings);
        try {
          const items = await Promise.all(SETUP_ITEMS.map(async (item) => ({ id: item.id, done: await item.done(deps) })));
          return Response.json({ ok: true, items }, { headers: { "cache-control": "no-store" } });
        } catch {
          const answer = jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
          answer.headers.set("cache-control", "no-store");
          return answer;
        }
      },
    }),
  ];
}
