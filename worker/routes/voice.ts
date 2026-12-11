import { z } from "zod";
import { hasPermission } from "../../platform/contracts";
import { RATE_LIMITS_GROUP } from "../../platform/settings";
import type { JoinDescriptor } from "../../platform/contracts";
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
  end(channelId: string): Promise<void>;
}

/** What the voice routes need, supplied by the host entry. */
export interface VoiceRouteServices<TBindings> {
  /** The live-show service, or null when no voice provider is set up. */
  readonly resolveVoice?: (bindings: TBindings) => VoiceShows | null;
}

const channelIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9_-]+$/);


const djJoinSchema = z.object({ channelId: channelIdSchema, role: z.enum(["host", "cohost"]).optional() });
const channelSchema = z.object({ channelId: channelIdSchema });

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
      rateLimit: { mode: "coordinator", scope: "studio.voice.join", ...RATE_LIMITS_GROUP.defaults["studio.voice.join"] },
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
      path: "/api/studio/voice/end",
      auth: { mode: "required" },
      authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
      rateLimit: { mode: "coordinator", scope: "studio.voice.end", ...RATE_LIMITS_GROUP.defaults["studio.voice.end"] },
      inputSchema: channelSchema,
      handler: ({ bindings, input }) => {
        const voice = services?.resolveVoice?.(bindings) ?? null;
        if (voice === null) return Promise.resolve(unavailable());
        return guarded(async () => {
          await voice.end(input.channelId);
          return Response.json({ ok: true });
        });
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/voice/listen",
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: { mode: "coordinator", scope: "voice.listen", ...RATE_LIMITS_GROUP.defaults["voice.listen"] },
      inputSchema: channelSchema,
      handler: ({ bindings, input }) => {
        const voice = services?.resolveVoice?.(bindings) ?? null;
        if (voice === null) return Promise.resolve(Response.json({ ok: true, status: "off" }));
        return guarded(async () => {
          // A random id per join: a listener has no account, and nothing here ties a join to a visitor.
          const outcome = await voice.joinAsListener(input.channelId, `l-${crypto.randomUUID()}`);
          return Response.json({ ok: true, ...outcome });
        });
      },
    }),
  ];
}
