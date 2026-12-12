import { z } from "zod";
import { hasPermission } from "../../platform/contracts";
import { routeRateLimit } from "./rateLimitSeed";
import { defineRoute, type RegisteredRoute } from "../http/defineRoute";
import { SERVER_GROUP, publicCacheControl } from "../../platform/settings";
import type { SettingsRouteServices } from "./settings";

const healthInputSchema = z.object({
  channelId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .default("default"),
});

const adminPingInputSchema = z.object({
  channelId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .default("default"),
});

export function createHealthRoute<TBindings>(services?: SettingsRouteServices<TBindings>): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "GET",
    path: "/api/health",
    auth: { mode: "public" },
    authorize: () => true,
    rateLimit: {
      mode: "cacheable-read",
      cacheControl: publicCacheControl(SERVER_GROUP.defaults),
      cacheKeyParams: ["channelId"],
    },
    inputSchema: healthInputSchema,
    handler: async ({ bindings, input }) => {
      // The cache time is an admin setting; the policy above is only the seed default.
      const server = await services?.resolveSettings?.(bindings)?.get("server");
      return Response.json(
        {
          ok: true,
          service: "euno",
          channelId: input.channelId,
          serverTimeUtcMs: Date.now(),
        },
        server === undefined
          ? undefined
          : {
              headers: { "cache-control": publicCacheControl(server) },
            },
      );
    },
  });
}

export function createAdminPingRoute<TBindings>(): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "GET",
    path: "/api/admin/ping",
    auth: { mode: "required" },
    authorize: ({ principal, input }) => hasPermission(principal, "admin:danger", input.channelId),
    rateLimit: routeRateLimit("admin.ping"),
    inputSchema: adminPingInputSchema,
    handler: ({ principal, input }) =>
      Response.json({
        ok: true,
        channelId: input.channelId,
        actorId: principal?.userId ?? null,
        role: principal?.role ?? null,
        serverTimeUtcMs: Date.now(),
      }),
  });
}
