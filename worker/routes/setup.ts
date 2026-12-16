import { z } from "zod";
import { hasPermission } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";
import { DEFAULT_STATION_NAME } from "../../core";
import type { SettingsRouteServices, SettingsRuntime } from "./settings";
import type { UsageAdminServices, UsageRouteServices } from "./usage";

/** What the checks may read. Later steps add what their own items need. */
export interface SetupDeps {
  readonly usage: UsageAdminServices | null;
  readonly settings: SettingsRuntime | null;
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
];

/** `GET /api/admin/setup`: which first-run steps are done. Site-wide admins only, never cached. */
export function createSetupRoutes<TBindings>(services?: UsageRouteServices<TBindings> & SettingsRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "GET",
      path: "/api/admin/setup",
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.setup.read"),
      inputSchema: z.object({}),
      handler: async ({ bindings }) => {
        const deps: SetupDeps = { usage: services?.resolveUsageAdmin?.(bindings) ?? null, settings: services?.resolveSettings?.(bindings) ?? null };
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
