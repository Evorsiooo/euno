import { z } from "zod";
import { hasPermission, type ReleaseInfo } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";

/** What the update check says. `status` is "off" (switched off), "unknown" (could not check) or "ok". */
export interface UpdatesAnswer {
  readonly enabled: boolean;
  readonly current: string;
  readonly status: "off" | "unknown" | "ok";
  /** Set only when a newer release exists. */
  readonly update: ReleaseInfo | null;
  /** The address of the "sync your repo" guide. */
  readonly guideUrl: string | null;
}

export interface UpdatesRuntime {
  check(): Promise<UpdatesAnswer>;
}

export interface UpdatesRouteServices<TBindings> {
  readonly resolveUpdates?: (bindings: TBindings) => UpdatesRuntime | null;
}

/**
 * `GET /api/admin/updates`: is a newer release out? Site admins only, so a listener can never cause the outside call;
 * never cached by browsers. A failed check is an ordinary answer (`status: "unknown"`), not an error.
 */
export function createUpdatesRoutes<TBindings>(services?: UpdatesRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "GET",
      path: "/api/admin/updates",
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "admin:danger"),
      rateLimit: routeRateLimit("admin.settings.read"),
      inputSchema: z.object({}),
      handler: async ({ bindings }) => {
        const runtime = services?.resolveUpdates?.(bindings) ?? null;
        if (runtime === null) return jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
        const answer = await runtime.check();
        return Response.json({ ok: true, ...answer }, { headers: { "cache-control": "no-store" } });
      },
    }),
  ];
}
