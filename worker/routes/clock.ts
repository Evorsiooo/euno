import { z } from "zod";
import { defineRoute, type RegisteredRoute } from "../http/defineRoute";

const clockInputSchema = z.object({
  channelId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .default("default"),
});

/**
 * Public uncached server clock endpoint returning UTC epoch milliseconds for
 * client monotonic RTT offset synchronization without DB or coordinator calls.
 */
export function createClockRoute<TBindings>(): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "GET",
    path: "/api/clock",
    auth: { mode: "public" },
    authorize: () => true,
    noDatabase: true,
    rateLimit: {
      mode: "cacheable-read",
      cacheControl: "no-store",
    },
    inputSchema: clockInputSchema,
    handler: ({ input }) =>
      Response.json({
        ok: true,
        channelId: input.channelId,
        serverTimeUtcMs: Date.now(),
      }),
  });
}
