import { z } from "zod";
import type { Coordinator, LeaseAcquireResult, SessionPrincipal } from "../../platform/contracts";
import { defineRoute, type RegisteredRoute } from "../http/defineRoute";

/** Service resolver injecting strongly consistent lease coordination into studio routes. */
export interface StudioLeaseRouteServices<TBindings> {
  readonly resolveCoordinator?: (bindings: TBindings) => Coordinator | null;
}

const channelIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9_-]+$/);

const ttlSecondsSchema = z.number().int().min(5).max(300);

const leaseAcquireOrRenewSchema = z.object({
  channelId: channelIdSchema,
  ttlSeconds: ttlSecondsSchema,
});

const leaseReleaseSchema = z.object({
  channelId: channelIdSchema,
  force: z.boolean().optional(),
});

function isAuthorizedStudioOperator(
  principal: SessionPrincipal | null,
  channelId: string,
): boolean {
  if (principal === null) {
    return false;
  }
  const hasOperatorRole = principal.role === "admin" || principal.role === "dj";
  const hasChannelAccess =
    principal.allowedChannelIds.includes("*") ||
    principal.allowedChannelIds.includes(channelId);
  return hasOperatorRole && hasChannelAccess;
}

function resolveCoordinator<TBindings>(
  bindings: TBindings,
  services?: StudioLeaseRouteServices<TBindings>,
): Coordinator | null {
  return services?.resolveCoordinator ? services.resolveCoordinator(bindings) : null;
}

function unauthorizedResponse(): Response {
  return Response.json(
    {
      ok: false,
      error: {
        code: "UNAUTHORIZED",
        message: "Authentication required",
      },
    },
    { status: 401 },
  );
}

function coordinatorUnavailableResponse(): Response {
  return Response.json(
    {
      ok: false,
      error: {
        code: "SERVICE_UNAVAILABLE",
        message: "Coordinator unavailable",
      },
    },
    { status: 503 },
  );
}

function leaseConflictResponse(
  message: string,
  lease: LeaseAcquireResult,
  role: SessionPrincipal["role"],
): Response {
  // Only admins may inspect which DJ currently holds a conflicting channel lease.
  const sanitizedLease =
    role === "admin"
      ? lease
      : { acquired: lease.acquired, expiresAtUtcMs: lease.expiresAtUtcMs };
  return Response.json(
    {
      ok: false,
      error: {
        code: "LEASE_CONFLICT",
        message,
      },
      lease: sanitizedLease,
    },
    { status: 409 },
  );
}

function createAcquireLeaseRoute<TBindings>(
  services?: StudioLeaseRouteServices<TBindings>,
): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "POST",
    path: "/api/studio/lease/acquire",
    auth: { mode: "required" },
    authorize: ({ principal, input }) => isAuthorizedStudioOperator(principal, input.channelId),
    rateLimit: {
      mode: "coordinator",
      scope: "studio.lease.acquire",
      maxRequests: 30,
      windowSeconds: 60,
    },
    inputSchema: leaseAcquireOrRenewSchema,
    handler: async ({ bindings, principal, input }) => {
      if (principal === null) {
        return unauthorizedResponse();
      }
      const coordinator = resolveCoordinator(bindings, services);
      if (coordinator === null) {
        return coordinatorUnavailableResponse();
      }
      const lease = await coordinator.acquireLease({
        channelId: input.channelId,
        holderId: principal.userId,
        ttlSeconds: input.ttlSeconds,
      });
      if (!lease.acquired) {
        return leaseConflictResponse("Channel lease held by another host", lease, principal.role);
      }
      return Response.json({
        ok: true,
        channelId: input.channelId,
        lease,
      });
    },
  });
}

function createRenewLeaseRoute<TBindings>(
  services?: StudioLeaseRouteServices<TBindings>,
): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "POST",
    path: "/api/studio/lease/renew",
    auth: { mode: "required" },
    authorize: ({ principal, input }) => isAuthorizedStudioOperator(principal, input.channelId),
    rateLimit: {
      mode: "coordinator",
      scope: "studio.lease.renew",
      maxRequests: 60,
      windowSeconds: 60,
    },
    inputSchema: leaseAcquireOrRenewSchema,
    handler: async ({ bindings, principal, input }) => {
      if (principal === null) {
        return unauthorizedResponse();
      }
      const coordinator = resolveCoordinator(bindings, services);
      if (coordinator === null) {
        return coordinatorUnavailableResponse();
      }
      const lease = await coordinator.renewLease({
        channelId: input.channelId,
        holderId: principal.userId,
        ttlSeconds: input.ttlSeconds,
      });
      if (!lease.acquired) {
        const message =
          lease.currentHolderId === null
            ? "Channel lease expired or not held"
            : "Channel lease held by another host";
        return leaseConflictResponse(message, lease, principal.role);
      }
      return Response.json({
        ok: true,
        channelId: input.channelId,
        lease,
      });
    },
  });
}

function createReleaseLeaseRoute<TBindings>(
  services?: StudioLeaseRouteServices<TBindings>,
): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "POST",
    path: "/api/studio/lease/release",
    auth: { mode: "required" },
    authorize: ({ principal, input }) =>
      isAuthorizedStudioOperator(principal, input.channelId) &&
      (input.force !== true || principal?.role === "admin"),
    rateLimit: {
      mode: "coordinator",
      scope: "studio.lease.release",
      maxRequests: 30,
      windowSeconds: 60,
    },
    inputSchema: leaseReleaseSchema,
    handler: async ({ bindings, principal, input }) => {
      if (principal === null) {
        return unauthorizedResponse();
      }
      const coordinator = resolveCoordinator(bindings, services);
      if (coordinator === null) {
        return coordinatorUnavailableResponse();
      }
      if (principal.role === "admin" && input.force === true) {
        const released = await coordinator.forceReleaseLease(input.channelId);
        return Response.json({
          ok: true,
          channelId: input.channelId,
          released,
        });
      }
      const released = await coordinator.releaseLease(input.channelId, principal.userId);
      if (!released) {
        return Response.json(
          {
            ok: false,
            error: {
              code: "LEASE_CONFLICT",
              message: "Channel lease is not held by caller",
            },
          },
          { status: 409 },
        );
      }
      return Response.json({
        ok: true,
        channelId: input.channelId,
        released: true,
      });
    },
  });
}

/**
 * Registers authenticated studio broadcast lease endpoints (`acquire`, `renew`, `release`).
 * Fails closed with `503` when no coordinator is configured and `409` on lease ownership conflicts.
 */
export function createStudioLeaseRoutes<TBindings>(
  services?: StudioLeaseRouteServices<TBindings>,
): readonly RegisteredRoute<TBindings>[] {
  return [
    createAcquireLeaseRoute(services),
    createRenewLeaseRoute(services),
    createReleaseLeaseRoute(services),
  ];
}
