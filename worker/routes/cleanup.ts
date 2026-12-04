import { z } from "zod";
import type { SessionPrincipal } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";

const settingsSchema = z
  .object({
    enabled: z.boolean(),
    intervalSeconds: z.number().int().min(10).max(2_592_000),
    batchSize: z.number().int().min(1).max(1_000),
    maxBatchesPerRun: z.number().int().min(1).max(1_000),
    expiryGraceSeconds: z.number().int().min(0).max(86_400),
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

const RATE_LIMIT = { mode: "coordinator", maxRequests: 60, windowSeconds: 60 } as const;

function isSiteAdmin(principal: SessionPrincipal | null): boolean {
  return principal !== null && principal.role === "admin" && principal.allowedChannelIds.includes("*");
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
      rateLimit: { ...RATE_LIMIT, scope: "admin.cleanup.read" },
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
      rateLimit: { ...RATE_LIMIT, scope: "admin.cleanup.write" },
      inputSchema: settingsSchema,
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
