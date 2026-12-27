import type { ScheduleRouteServices } from "./schedule";
import { logError } from "../http/log";
import { z } from "zod";
import { hasPermission, type JoinDescriptor } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute, type RouteAudit } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";

/** `ended`: there is no show of somebody else to be in. `refused`: removed from this show, or it has its number of co-hosts. */
export type CohostJoinOutcome =
  | { readonly status: "ended" }
  | { readonly status: "off" }
  | { readonly status: "paused" }
  | { readonly status: "refused" }
  | { readonly status: "joined"; readonly join: JoinDescriptor };

export type CohostState = { readonly in: false } | { readonly in: true; readonly activeProviderId: string | null; readonly plan: "stay"; readonly listenersPaused: boolean };

export interface StudioCohostRuntime {
  /** `onShow`: whether the person is on the schedule for the host's show (admins always count). */
  join(channelId: string, userId: string, onShow: (hostId: string) => Promise<boolean>): Promise<CohostJoinOutcome>;
  invite(channelId: string, holderId: string, username: string): Promise<"invited" | "unknown" | "not_live">;
  state(channelId: string, userId: string): Promise<CohostState>;
  leave(channelId: string, userId: string): Promise<void>;
  /** Null when this person is not running the show. */
  list(channelId: string, holderId: string): Promise<readonly { readonly userId: string; readonly username: string | null }[] | null>;
  remove(channelId: string, holderId: string, userId: string): Promise<boolean>;
}

export interface StudioCohostRouteServices<TBindings> extends ScheduleRouteServices<TBindings> {
  readonly resolveStudioCohosts?: () => StudioCohostRuntime;
}

const channelId = z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/);
const channelSchema = z.object({ channelId });
const inviteSchema = z.object({ channelId, username: z.string().trim().min(1).max(100) });
const removeSchema = z.object({ channelId, userId: z.string().min(1).max(256) });

const unavailable = (): Response => jsonError(503, "SERVICE_UNAVAILABLE", "Studio unavailable");
const notLive = (): Response => jsonError(409, "CONFLICT", "You are not live");

/** Every co-host route is for a DJ of the channel; who may see and remove is decided by who runs the show. */
export function createStudioCohostRoutes<TBindings>(services?: StudioCohostRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  const route = <T extends { readonly channelId: string }>(
    action: string,
    inputSchema: z.ZodType<T>,
    work: (cohosts: StudioCohostRuntime, userId: string, input: T, onShow: (hostId: string) => Promise<boolean>) => Promise<Response>,
    limit: "studio.cohosts" | "studio.cohosts.join" = "studio.cohosts",
    audit?: (input: T) => RouteAudit,
  ): RegisteredRoute<TBindings> =>
    defineRoute({
      method: "POST",
      path: `/api/studio/cohosts/${action}`,
      auth: { mode: "required" },
      authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
      rateLimit: routeRateLimit(limit),
      inputSchema,
      audit: ({ input }) => audit?.(input) ?? null,
      handler: async ({ bindings, principal, input }) => {
        const cohosts = services?.resolveStudioCohosts?.();
        if (cohosts === undefined || principal === null) return unavailable();
        try {
          return await work(cohosts, principal.userId, input, async (hostId) =>
            hasPermission(principal, "admin:danger", input.channelId) || ((await services?.resolveSchedule?.(bindings)?.sharesShow(principal.userId, hostId)) ?? false),
          );
        } catch (error) {
          logError("studio_cohosts_error", error);
          return unavailable();
        }
      },
    });

  return [
    route("join", channelSchema, async (cohosts, userId, input, onShow) => Response.json({ ok: true, ...(await cohosts.join(input.channelId, userId, onShow)) }), "studio.cohosts.join"),
    route("invite", inviteSchema, async (cohosts, userId, input) => {
      const outcome = await cohosts.invite(input.channelId, userId, input.username);
      if (outcome === "not_live") return notLive();
      return outcome === "invited" ? Response.json({ ok: true }) : jsonError(404, "NOT_FOUND", "Not found");
    }, "studio.cohosts.join", (input) => ({ action: "studio.cohost_invite", target: input.username })),
    route("state", channelSchema, async (cohosts, userId, input) => Response.json({ ok: true, ...(await cohosts.state(input.channelId, userId)) })),
    route("leave", channelSchema, async (cohosts, userId, input) => {
      await cohosts.leave(input.channelId, userId);
      return Response.json({ ok: true });
    }),
    route("list", channelSchema, async (cohosts, userId, input) => {
      const list = await cohosts.list(input.channelId, userId);
      return list === null ? notLive() : Response.json({ ok: true, cohosts: list });
    }),
    route("remove", removeSchema, async (cohosts, userId, input) => ((await cohosts.remove(input.channelId, userId, input.userId)) ? Response.json({ ok: true }) : notLive())),
  ];
}
