import type { StudioSessionRouteServices } from "./studio";
import { z } from "zod";
import { hasPermission } from "../../platform/contracts";
import type { JoinDescriptor } from "../../platform/contracts";
import { routeRateLimit } from "./rateLimitSeed";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";

/** The live-show operations the routes use. The host supplies the implementation (`worker/voiceShows.ts`), which logs failure detail itself and throws on failure. */
export interface VoiceShows {
  joinAsDj(
    channelId: string,
    participantId: string,
    role: "host" | "cohost",
  ): Promise<{ readonly join: JoinDescriptor; readonly backup: JoinDescriptor | null; readonly plan: string }>;
  joinAsListener(
    channelId: string,
    participantId: string,
  ): Promise<{ readonly status: "off" } | { readonly status: "paused" } | { readonly status: "joined"; readonly join: JoinDescriptor }>;
  /** Whether asking to listen now would hand out a join: a show with voice is live and listeners are not paused. */
  listenerWouldJoin(channelId: string): Promise<boolean>;
  listenerHeartbeat(channelId: string): Promise<{ readonly status: "off" | "paused" } | { readonly status: "counted"; readonly providerId: string }>;
  djState(
    channelId: string,
    participantId: string,
  ): Promise<{ readonly activeProviderId: string | null; readonly plan: string; readonly listenersPaused: boolean }>;
  /** False when someone else is running the show. */
  endBy(channelId: string, participantId: string): Promise<boolean>;
}

/** What the voice routes need, supplied by the host entry. */
export interface VoiceRouteServices<TBindings> extends Partial<Pick<StudioSessionRouteServices<TBindings>, "resolveStudioSessions">> {
  /** The live-show service, or null when no voice provider is set up. */
  readonly resolveVoice?: (bindings: TBindings) => VoiceShows | null;
}

/**
 * A listener told "no voice" still needs to know whether a show is on: a DJ without voice can change the queue, and the
 * player then watches for it. A failed look counts as no show.
 */
async function noVoice<TBindings>(services: VoiceRouteServices<TBindings> | undefined, bindings: TBindings, channelId: string): Promise<Response> {
  let show = false;
  try {
    const outcome = await services?.resolveStudioSessions?.(bindings)?.sync(channelId);
    show = outcome?.status === "ok" && outcome.live;
  } catch {
    show = false;
  }
  return Response.json({ ok: true, status: "off", ...(show ? { show } : {}) });
}

const channelIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9_-]+$/);

const djJoinSchema = z.object({ channelId: channelIdSchema, role: z.enum(["host", "cohost"]).optional() });
const channelSchema = z.object({ channelId: channelIdSchema });

/** No join, no check. A voice layer that cannot answer keeps the check on. */
async function joinNeedsCheck(voice: VoiceShows | null, body: unknown): Promise<boolean> {
  const input = channelSchema.safeParse(body);
  if (voice === null || !input.success) return false;
  try {
    return await voice.listenerWouldJoin(input.data.channelId);
  } catch {
    return true;
  }
}

const unavailable = (): Response => jsonError(503, "SERVICE_UNAVAILABLE", "Voice unavailable");

/** Any failure of the voice layer becomes the same generic answer; the service has already logged the detail. */
async function guarded(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch {
    return unavailable();
  }
}

/**
 * Live voice routes. A DJ with studio access to the channel starts or joins its show and gets a
 * join (plus a pre-warm join when the provider is nearly full); anyone can ask to listen and gets a
 * join, "live voice paused", or "off". `end` closes the show's rooms. Every failure answers the
 * same generic 503.
 */
export function createVoiceRoutes<TBindings>(
  services?: VoiceRouteServices<TBindings>,
): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "POST",
      path: "/api/studio/voice/join",
      auth: { mode: "required" },
      authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
      rateLimit: routeRateLimit("studio.voice.join"),
      inputSchema: djJoinSchema,
      handler: ({ bindings, principal, input }) => {
        const voice = services?.resolveVoice?.(bindings) ?? null;
        if (voice === null || principal === null) return Promise.resolve(unavailable());
        return guarded(async () => {
          const outcome = await voice.joinAsDj(input.channelId, principal.userId, input.role ?? "host");
          return Response.json({ ok: true, ...outcome });
        });
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/studio/voice/state",
      auth: { mode: "required" },
      authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
      rateLimit: routeRateLimit("studio.voice.state"),
      inputSchema: channelSchema,
      handler: ({ bindings, principal, input }) => {
        const voice = services?.resolveVoice?.(bindings) ?? null;
        // No voice service set up: the studio says so before the DJ goes live.
        if (voice === null) return Promise.resolve(Response.json({ ok: true, available: false }));
        if (principal === null) return Promise.resolve(unavailable());
        return guarded(async () => Response.json({ ok: true, ...(await voice.djState(input.channelId, principal.userId)) }));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/studio/voice/end",
      auth: { mode: "required" },
      authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
      rateLimit: routeRateLimit("studio.voice.end"),
      inputSchema: channelSchema,
      handler: ({ bindings, principal, input }) => {
        const voice = services?.resolveVoice?.(bindings) ?? null;
        if (voice === null || principal === null) return Promise.resolve(unavailable());
        return guarded(async () =>
          (await voice.endBy(input.channelId, principal.userId)) ? Response.json({ ok: true }) : jsonError(409, "CONFLICT", "You are not live"),
        );
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/voice/listen",
      // Only a real join is checked: players ask every minute, mostly to hear that there is no voice.
      botCheck: ({ bindings, body }) => joinNeedsCheck(services?.resolveVoice?.(bindings) ?? null, body),
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: routeRateLimit("voice.listen"),
      inputSchema: channelSchema,
      handler: ({ bindings, input }) => {
        const voice = services?.resolveVoice?.(bindings) ?? null;
        if (voice === null) return noVoice(services, bindings, input.channelId);
        return guarded(async () => {
          // A random id per join: a listener has no account, and nothing here ties a join to a visitor.
          const outcome = await voice.joinAsListener(input.channelId, `l-${crypto.randomUUID()}`);
          if (outcome.status === "off") return noVoice(services, bindings, input.channelId);
          return Response.json({ ok: true, ...outcome });
        });
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/voice/heartbeat",
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: routeRateLimit("voice.heartbeat"),
      inputSchema: channelSchema,
      handler: ({ bindings, input }) => {
        const voice = services?.resolveVoice?.(bindings) ?? null;
        if (voice === null) return Promise.resolve(Response.json({ ok: true, status: "off" }));
        return guarded(async () => Response.json({ ok: true, ...(await voice.listenerHeartbeat(input.channelId)) }));
      },
    }),
  ];
}
