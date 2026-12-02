import { z } from "zod";
import type {
  QuotaAccountant,
  QuotaGateDecision,
  QuotaUsageSnapshot,
} from "../../platform/contracts";
import { defineRoute, type RegisteredRoute } from "../http/defineRoute";

/** Service resolvers supplying quota accounting and circuit-breaker evaluation. */
export interface QuotaRouteServices<TBindings> {
  readonly resolveQuotaAccountant?: (bindings: TBindings) => QuotaAccountant | null;
  readonly evaluateQuota?: (snapshot: QuotaUsageSnapshot) => QuotaGateDecision;
}

const quotaInputSchema = z.object({
  channelId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .default("default"),
});

/**
 * Registers the admin-only quota inspection endpoint (`GET /api/admin/quota`).
 * Fails closed with `503` when quota accounting services are unconfigured.
 */
export function createAdminQuotaRoute<TBindings>(
  services?: QuotaRouteServices<TBindings>,
): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "GET",
    path: "/api/admin/quota",
    auth: { mode: "required" },
    authorize: ({ principal, input }) =>
      principal !== null &&
      principal.role === "admin" &&
      (principal.allowedChannelIds.includes("*") ||
        principal.allowedChannelIds.includes(input.channelId)),
    rateLimit: {
      mode: "coordinator",
      scope: "admin.quota",
      maxRequests: 60,
      windowSeconds: 60,
    },
    inputSchema: quotaInputSchema,
    handler: async ({ bindings, input }) => {
      const accountant = services?.resolveQuotaAccountant
        ? services.resolveQuotaAccountant(bindings)
        : null;
      if (accountant === null) {
        return Response.json(
          {
            ok: false,
            error: {
              code: "SERVICE_UNAVAILABLE",
              message: "Quota accountant unavailable",
            },
          },
          { status: 503 },
        );
      }

      const nowUtcMs = Date.now();
      const snapshot = await accountant.getSnapshot(nowUtcMs);
      const decision = services?.evaluateQuota
        ? services.evaluateQuota(snapshot)
        : await accountant.checkBudget({ nowUtcMs: snapshot.capturedAtUtcMs });

      return Response.json({
        ok: true,
        channelId: input.channelId,
        snapshot,
        decision,
        serverTimeUtcMs: nowUtcMs,
      });
    },
  });
}
