import type { ReplayRouteServices } from "./replays";
import { z } from "zod";
import { hasPermission, type Coordinator, type LeaseAcquireResult, type SessionPrincipal } from "../../platform/contracts";
import { STUDIO_LEASE_GROUP } from "../../platform/settings";
import { routeRateLimit } from "./rateLimitSeed";
import { logError } from "../http/log";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import type { AccountRouteServices } from "./accounts";
import type { ScheduleRouteServices } from "./schedule";
import type { SettingsRouteServices } from "./settings";
import type { VoiceRouteServices } from "./voice";

/** Service resolver injecting strongly consistent lease coordination into studio routes. */
export interface StudioLeaseRouteServices<TBindings> extends SettingsRouteServices<TBindings>, AccountRouteServices<TBindings>, ReplayRouteServices<TBindings>, ScheduleRouteServices<TBindings>, VoiceRouteServices<TBindings> {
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

/**
 * Admins may broadcast at any time. Everyone else only in the slot the schedule gives them, so a schedule that cannot be
 * read lets nobody else on. Gives the longest lease they may have (the slot's end, so it cannot run on into the next
 * show), or the refusal to answer with, with their next slot.
 */
async function slotLimit<TBindings>(
  bindings: TBindings,
  principal: SessionPrincipal,
  channelId: string,
  services?: StudioLeaseRouteServices<TBindings>,
): Promise<number | Response> {
  if (hasPermission(principal, "admin:danger", channelId)) return Number.POSITIVE_INFINITY;
  const schedule = services?.resolveSchedule?.(bindings) ?? null;
  if (schedule === null) return jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
  try {
    const state = await schedule.slot(principal.userId);
    if (!state.open || state.slot === null) return jsonError(403, "NOT_SCHEDULED", "You are not scheduled now", undefined, { next: state.slot });
    // Rounded up, so the lease never lapses while the slot is still open: a renewal then meets the closed slot and says so.
    return Math.max(1, Math.ceil((state.slot.closesAtUtcMs - state.nowUtcMs) / 1_000));
  } catch (error) {
    logError("studio_slot_error", error);
    return jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
  }
}

/** Their time is up: voice and show end now rather than when the lease runs out. */
async function cutOff<TBindings>(services: StudioLeaseRouteServices<TBindings> | undefined, bindings: TBindings, coordinator: Coordinator, channelId: string, userId: string): Promise<void> {
  try {
    await services?.resolveVoice?.(bindings)?.endBy(channelId, userId);
  } catch (error) {
    // The rooms close at the next voice request instead.
    logError("studio_cutoff_voice_error", error);
  }
  // The capped lease has often just run out by itself; the show is over all the same, unless someone else has it.
  if ((await coordinator.releaseLease(channelId, userId)) || (await coordinator.getLease(channelId)) === null) await showEnded(services, bindings, channelId);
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
      const limit = await slotLimit(bindings, principal, input.channelId, services);
      if (limit instanceof Response) return limit;
      const granted = Math.min(ttlSeconds, limit);
      const lease = await coordinator.acquireLease({
        channelId: input.channelId,
        holderId: principal.userId,
        ttlSeconds: granted,
      });
      if (!lease.acquired) {
        const holderName = await holderNameFor(bindings, lease.currentHolderId, principal, input.channelId, services);
        return leaseConflictResponse("Channel lease held by another host", lease, principal, input.channelId, holderName);
      }
      // The lifetime, so the browser can time renewals without comparing its clock with the server's.
      return Response.json({ ok: true, channelId: input.channelId, lease, ttlSeconds: granted });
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
      const limit = await slotLimit(bindings, principal, input.channelId, services);
      if (limit instanceof Response) {
        if (limit.status === 403) await cutOff(services, bindings, coordinator, input.channelId, principal.userId);
        return limit;
      }
      const granted = Math.min(ttlSeconds, limit);
      const lease = await coordinator.renewLease({
        channelId: input.channelId,
        holderId: principal.userId,
        ttlSeconds: granted,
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
      return Response.json({ ok: true, channelId: input.channelId, lease, ttlSeconds: granted });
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

/** `GET /api/studio/slot`: whether this person may go on air now, and their show that is on or comes next. */
function createSlotRoute<TBindings>(services?: StudioLeaseRouteServices<TBindings>): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "GET",
    path: "/api/studio/slot",
    auth: { mode: "required" },
    authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
    rateLimit: routeRateLimit("studio.queue"),
    inputSchema: z.object({ channelId: channelIdSchema }),
    handler: async ({ bindings, principal, input }) => {
      const schedule = services?.resolveSchedule?.(bindings) ?? null;
      if (principal === null || schedule === null) return jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
      try {
        const state = await schedule.slot(principal.userId);
        const anyTime = hasPermission(principal, "admin:danger", input.channelId);
        return Response.json({ ok: true, anyTime, ...state, open: anyTime || state.open }, { headers: { "cache-control": "no-store" } });
      } catch (error) {
        logError("studio_slot_error", error);
        return jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
      }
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
    createSlotRoute(services),
  ];
}
