import type { ReplayRouteServices } from "./replays";
import { z } from "zod";
import { hasPermission, type Coordinator, type LeaseAcquireResult, type SessionPrincipal } from "../../platform/contracts";
import { STUDIO_LEASE_GROUP } from "../../platform/settings";
import { routeRateLimit } from "./rateLimitSeed";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import type { AccountRouteServices } from "./accounts";
import type { SettingsRouteServices } from "./settings";

/** Service resolver injecting strongly consistent lease coordination into studio routes. */
export interface StudioLeaseRouteServices<TBindings> extends SettingsRouteServices<TBindings>, AccountRouteServices<TBindings>, ReplayRouteServices<TBindings> {
  readonly resolveCoordinator?: (bindings: TBindings) => Coordinator | null;
}

const channelIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9_-]+$/);

/** Shape only. The allowed range and the default are the admin's `studioLease` settings. */
const ttlSecondsSchema = z.number().int().positive().optional();

const leaseAcquireOrRenewSchema = z.object({
  channelId: channelIdSchema,
  ttlSeconds: ttlSecondsSchema,
});

const leaseReleaseSchema = z.object({
  channelId: channelIdSchema,
  force: z.boolean().optional(),
});

/** The lease lifetime to use, or `null` when the caller asked for one outside the admin's bounds. */
async function resolveTtlSeconds<TBindings>(
  bindings: TBindings,
  requested: number | undefined,
  services?: StudioLeaseRouteServices<TBindings>,
): Promise<number | null> {
  const lease = (await services?.resolveSettings?.(bindings)?.get("studioLease")) ?? STUDIO_LEASE_GROUP.defaults;
  const ttl = requested ?? lease.defaultTtlSeconds;
  return ttl >= lease.minTtlSeconds && ttl <= lease.maxTtlSeconds ? ttl : null;
}

function resolveCoordinator<TBindings>(
  bindings: TBindings,
  services?: StudioLeaseRouteServices<TBindings>,
): Coordinator | null {
  return services?.resolveCoordinator ? services.resolveCoordinator(bindings) : null;
}

function unauthorizedResponse(): Response {
  return jsonError(401, "UNAUTHORIZED", "Authentication required");
}

function coordinatorUnavailableResponse(): Response {
  return jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
}

function leaseConflictResponse(
  message: string,
  lease: LeaseAcquireResult,
  principal: SessionPrincipal,
  channelId: string,
  holderName?: string,
): Response {
  // Only admins may inspect which DJ currently holds a conflicting channel lease.
  const sanitizedLease =
    hasPermission(principal, "admin:danger", channelId)
      ? lease
      : { acquired: lease.acquired, expiresAtUtcMs: lease.expiresAtUtcMs };
  return jsonError(409, "LEASE_CONFLICT", message, undefined, { lease: sanitizedLease, ...(holderName === undefined ? {} : { holderName }) });
}

/** The live DJ's username, for the admin's "Take over" question. Never sent to anyone else; a failed read leaves it out. */
async function holderNameFor<TBindings>(
  bindings: TBindings,
  holderId: string | null,
  principal: SessionPrincipal,
  channelId: string,
  services?: StudioLeaseRouteServices<TBindings>,
): Promise<string | undefined> {
  if (holderId === null || !hasPermission(principal, "admin:danger", channelId)) return undefined;
  try {
    return (await services?.resolveAccounts?.(bindings)?.service.describeAccount(holderId))?.username;
  } catch {
    return undefined;
  }
}

function createAcquireLeaseRoute<TBindings>(
  services?: StudioLeaseRouteServices<TBindings>,
): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "POST",
    path: "/api/studio/lease/acquire",
    auth: { mode: "required" },
    authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
    rateLimit: routeRateLimit("studio.lease.acquire"),
    inputSchema: leaseAcquireOrRenewSchema,
    handler: async ({ bindings, principal, input }) => {
      if (principal === null) {
        return unauthorizedResponse();
      }
      const coordinator = resolveCoordinator(bindings, services);
      if (coordinator === null) {
        return coordinatorUnavailableResponse();
      }
      const ttlSeconds = await resolveTtlSeconds(bindings, input.ttlSeconds, services);
      if (ttlSeconds === null) {
        return jsonError(400, "INVALID_INPUT", "Invalid request parameters");
      }
      const lease = await coordinator.acquireLease({
        channelId: input.channelId,
        holderId: principal.userId,
        ttlSeconds,
      });
      if (!lease.acquired) {
        const holderName = await holderNameFor(bindings, lease.currentHolderId, principal, input.channelId, services);
        return leaseConflictResponse("Channel lease held by another host", lease, principal, input.channelId, holderName);
      }
      // The lifetime, so the browser can time renewals without comparing its clock with the server's.
      return Response.json({ ok: true, channelId: input.channelId, lease, ttlSeconds });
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
    authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
    rateLimit: routeRateLimit("studio.lease.renew"),
    inputSchema: leaseAcquireOrRenewSchema,
    handler: async ({ bindings, principal, input }) => {
      if (principal === null) {
        return unauthorizedResponse();
      }
      const coordinator = resolveCoordinator(bindings, services);
      if (coordinator === null) {
        return coordinatorUnavailableResponse();
      }
      const ttlSeconds = await resolveTtlSeconds(bindings, input.ttlSeconds, services);
      if (ttlSeconds === null) {
        return jsonError(400, "INVALID_INPUT", "Invalid request parameters");
      }
      const lease = await coordinator.renewLease({
        channelId: input.channelId,
        holderId: principal.userId,
        ttlSeconds,
      });
      if (!lease.acquired) {
        const message =
          lease.currentHolderId === null
            ? "Channel lease expired or not held"
            : "Channel lease held by another host";
        return leaseConflictResponse(message, lease, principal, input.channelId);
      }
      await services?.resolveReplays?.(bindings)?.seen(input.channelId, principal.userId);
      // The lifetime, so the browser can time renewals without comparing its clock with the server's.
      return Response.json({ ok: true, channelId: input.channelId, lease, ttlSeconds });
    },
  });
}

/** A released lease ends the show, and with it the record kept for its replay. */
async function showEnded<TBindings>(services: StudioLeaseRouteServices<TBindings> | undefined, bindings: TBindings, channelId: string): Promise<void> {
  await services?.resolveReplays?.(bindings)?.ended(channelId);
}

function createReleaseLeaseRoute<TBindings>(
  services?: StudioLeaseRouteServices<TBindings>,
): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "POST",
    path: "/api/studio/lease/release",
    auth: { mode: "required" },
    authorize: ({ principal, input }) =>
      hasPermission(principal, "studio:control", input.channelId) &&
      (input.force !== true || hasPermission(principal, "admin:danger", input.channelId)),
    rateLimit: routeRateLimit("studio.lease.release"),
    inputSchema: leaseReleaseSchema,
    handler: async ({ bindings, principal, input }) => {
      if (principal === null) {
        return unauthorizedResponse();
      }
      const coordinator = resolveCoordinator(bindings, services);
      if (coordinator === null) {
        return coordinatorUnavailableResponse();
      }
      if (hasPermission(principal, "admin:danger", input.channelId) && input.force === true) {
        const released = await coordinator.forceReleaseLease(input.channelId);
        if (released) await showEnded(services, bindings, input.channelId);
        return Response.json({
          ok: true,
          channelId: input.channelId,
          released,
        });
      }
      const released = await coordinator.releaseLease(input.channelId, principal.userId);
      if (!released) {
        return jsonError(409, "LEASE_CONFLICT", "Channel lease is not held by caller");
      }
      await showEnded(services, bindings, input.channelId);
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
