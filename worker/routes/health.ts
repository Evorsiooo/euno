import { z } from "zod";
import { defineRoute, type RegisteredRoute } from "../http/defineRoute";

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

export function createHealthRoute<TBindings>(): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "GET",
    path: "/api/health",
    auth: { mode: "public" },
    authorize: () => true,
    rateLimit: {
      mode: "cacheable-read",
      cacheControl: "public, max-age=5, stale-while-revalidate=10",
    },
    inputSchema: healthInputSchema,
    handler: ({ input }) =>
      Response.json({
        ok: true,
        service: "euno",
        channelId: input.channelId,
        serverTimeUtcMs: Date.now(),
      }),
  });
}

export function createAdminPingRoute<TBindings>(): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "GET",
    path: "/api/admin/ping",
    auth: { mode: "required" },
    authorize: ({ principal, input }) =>
      principal !== null &&
      principal.role === "admin" &&
      (principal.allowedChannelIds.includes("*") ||
        principal.allowedChannelIds.includes(input.channelId)),
    rateLimit: {
      mode: "coordinator",
      scope: "admin.ping",
      maxRequests: 60,
      windowSeconds: 60,
    },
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
