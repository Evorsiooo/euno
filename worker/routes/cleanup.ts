import { z } from "zod";
import { CLEANUP_SETTING_BOUNDS as BOUNDS, hasPermission, type SessionPrincipal } from "../../platform/contracts";
import { routeRateLimit } from "./rateLimitSeed";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";

const settingsSchema = z
  .object({
    enabled: z.boolean(),
    intervalSeconds: z.number().int().min(BOUNDS.intervalSeconds.min).max(BOUNDS.intervalSeconds.max),
    batchSize: z.number().int().min(BOUNDS.batchSize.min).max(BOUNDS.batchSize.max),
    maxBatchesPerRun: z.number().int().min(BOUNDS.maxBatchesPerRun.min).max(BOUNDS.maxBatchesPerRun.max),
    expiryGraceSeconds: z.number().int().min(BOUNDS.expiryGraceSeconds.min).max(BOUNDS.expiryGraceSeconds.max),
  })
  .strict();

/** Admin cleanup settings. Same shape as the settings in `platform/adapters/cleanup`. */
export type CleanupSettingsView = z.infer<typeof settingsSchema>;

/** What the admin cleanup routes need, supplied by the host entry. */
export interface CleanupAdminServices {
  readonly settingsStore: {
    load(): Promise<CleanupSettingsView>;
    save(settings: CleanupSettingsView): Promise<void>;
  };
  /** Called after a save so this instance reloads at once; other instances reload within a minute. */
  readonly invalidate: () => void;
}

/** Service resolver for the admin cleanup routes. */
export interface CleanupRouteServices<TBindings> {
  readonly resolveCleanupAdmin?: (bindings: TBindings) => CleanupAdminServices | null;
}

function isSiteAdmin(principal: SessionPrincipal | null): boolean {
  return hasPermission(principal, "admin:danger");
}

/**
 * Admin cleanup settings (site-wide, so admins with access to every channel only):
 * `GET /api/admin/cleanup` shows them, `PUT /api/admin/cleanup` replaces them.
 */
export function createAdminCleanupRoutes<TBindings>(
  services?: CleanupRouteServices<TBindings>,
): readonly RegisteredRoute<TBindings>[] {
  const resolve = (bindings: TBindings): CleanupAdminServices | null =>
    services?.resolveCleanupAdmin ? services.resolveCleanupAdmin(bindings) : null;
  const unavailable = (): Response => jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");

  return [
    defineRoute({
      method: "GET",
      path: "/api/admin/cleanup",
      auth: { mode: "required" },
      authorize: ({ principal }) => isSiteAdmin(principal),
      rateLimit: routeRateLimit("admin.cleanup.read"),
      inputSchema: z.object({}),
      handler: async ({ bindings }) => {
        const admin = resolve(bindings);
        if (admin === null) {
          return unavailable();
        }
        return Response.json({ ok: true, settings: await admin.settingsStore.load() });
      },
    }),
    defineRoute({
      method: "PUT",
      path: "/api/admin/cleanup",
      auth: { mode: "required" },
      authorize: ({ principal }) => isSiteAdmin(principal),
      rateLimit: routeRateLimit("admin.cleanup.write"),
      inputSchema: settingsSchema,
      audit: () => ({ action: "cleanup.save", target: null }),
      handler: async ({ bindings, input }) => {
        const admin = resolve(bindings);
        if (admin === null) {
          return unavailable();
        }
        await admin.settingsStore.save(input);
        admin.invalidate();
        return Response.json({ ok: true });
      },
    }),
  ];
}
