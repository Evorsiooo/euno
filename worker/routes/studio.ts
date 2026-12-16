import { z } from "zod";
import { hasPermission } from "../../platform/contracts";
import { STUDIO_PROTOCOL_GROUP } from "../../platform/settings";
import { routeRateLimit } from "./rateLimitSeed";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import type { SettingsRouteServices } from "./settings";
import type { StudioSubmitOutcome, StudioSyncOutcome } from "../studioSessions";

/** The studio session operations the routes use. The host supplies the implementation (`worker/studioSessions.ts`), which logs failure detail itself and throws on failure. */
export interface StudioSessions {
  submit(input: {
    readonly channelId: string;
    readonly holderId: string;
    readonly epoch: number;
    readonly sessionId: string | undefined;
    readonly rawCommand: Readonly<Record<string, unknown>>;
  }): Promise<StudioSubmitOutcome>;
  sync(channelId: string, sinceSeq: number, sessionId: string | undefined): Promise<StudioSyncOutcome>;
}

/** What the studio command and sync routes need, supplied by the host entry. */
export interface StudioSessionRouteServices<TBindings> extends SettingsRouteServices<TBindings> {
  /** The studio session service, or null when none is set up. */
  readonly resolveStudioSessions?: (bindings: TBindings) => StudioSessions | null;
}

const channelIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9_-]+$/);

const commandSchema = z.object({
  channelId: channelIdSchema,
  /** The epoch the DJ got from the lease routes. */
  epoch: z.number().int().positive(),
  /** The live session. Left out only for `broadcast.start`, which begins a new one. */
  sessionId: z.string().trim().min(1).max(128).optional(),
  /** The command without channel, sender, sequence number or time: the server sets those. Checked by the protocol parser. */
  command: z.record(z.string(), z.unknown()),
});

const syncSchema = z.object({
  channelId: channelIdSchema,
  sinceSeq: z.coerce.number().int().min(0).default(0),
  sessionId: z.string().trim().min(1).max(128).optional(),
});

const unavailable = (): Response => jsonError(503, "SERVICE_UNAVAILABLE", "Studio unavailable");

/**
 * Studio command and sync routes. A DJ who holds the channel's lease sends commands; the server
 * checks the lease and its epoch, numbers each command and stamps its time, and keeps the bounded
 * log. Anyone can read the log back (`GET /api/studio/sync`) to start from the current state and
 * follow by polling. Every failure answers a short generic text.
 */
export function createStudioSessionRoutes<TBindings>(
  services?: StudioSessionRouteServices<TBindings>,
): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "POST",
      path: "/api/studio/command",
      auth: { mode: "required" },
      authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
      rateLimit: routeRateLimit("studio.command"),
      inputSchema: commandSchema,
      handler: async ({ bindings, principal, input }) => {
        if (principal === null) {
          return jsonError(401, "UNAUTHORIZED", "Authentication required");
        }
        const studio = services?.resolveStudioSessions?.(bindings) ?? null;
        if (studio === null) {
          return unavailable();
        }
        let outcome: StudioSubmitOutcome;
        try {
          outcome = await studio.submit({
            channelId: input.channelId,
            holderId: principal.userId,
            epoch: input.epoch,
            sessionId: input.sessionId,
            rawCommand: input.command,
          });
        } catch {
          return unavailable();
        }
        switch (outcome.status) {
          case "ok":
            return Response.json({ ok: true, seq: outcome.seq, sessionId: outcome.sessionId });
          case "invalid":
            return jsonError(400, "INVALID_INPUT", "Invalid request parameters");
          case "not_holder":
            return jsonError(409, "LEASE_CONFLICT", "Channel lease is not held by caller");
          case "state":
            return jsonError(409, "STUDIO_STATE", "Studio state changed");
          case "busy":
            return unavailable();
        }
      },
    }),
    defineRoute({
      method: "GET",
      path: "/api/studio/sync",
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: {
        mode: "cacheable-read",
        cacheControl: `public, max-age=${STUDIO_PROTOCOL_GROUP.defaults.syncCacheSeconds}`,
        cacheKeyParams: ["channelId", "sinceSeq", "sessionId"],
      },
      inputSchema: syncSchema,
      handler: async ({ bindings, input }) => {
        const studio = services?.resolveStudioSessions?.(bindings) ?? null;
        if (studio === null) {
          return unavailable();
        }
        let outcome: StudioSyncOutcome;
        let seconds: number = STUDIO_PROTOCOL_GROUP.defaults.syncCacheSeconds;
        try {
          seconds = (await services?.resolveSettings?.(bindings)?.get("studioProtocol"))?.syncCacheSeconds ?? seconds;
          outcome = await studio.sync(input.channelId, input.sinceSeq, input.sessionId);
        } catch {
          return unavailable();
        }
        return Response.json(outcome, {
          headers: { "cache-control": seconds === 0 ? "no-store" : `public, max-age=${seconds}` },
        });
      },
    }),
  ];
}
