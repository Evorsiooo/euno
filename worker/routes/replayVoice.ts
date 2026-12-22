import { z } from "zod";
import { hasPermission } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";

/** The kinds of recording browsers make, and the file ending of each. */
export const VOICE_TYPES = { "audio/webm": "webm", "audio/mp4": "m4a", "audio/ogg": "ogg" } as const;

export interface VoiceFile {
  readonly channelId: string;
  readonly replayId: string;
}

export interface ReplayVoiceRuntime {
  /** The show this DJ is hosting, if its voice is to be recorded, and how. */
  show(userId: string, channelId: string): Promise<{ readonly replayId: string | null; readonly segmentSeconds: number; readonly bitsPerSecond: number }>;
  /** A link to send one file to. Null when it may not be sent. */
  reserve(userId: string, file: VoiceFile & { readonly bytes: number; readonly contentType: keyof typeof VOICE_TYPES }): Promise<{ readonly uploadId: string; readonly uploadUrl: string; readonly contentType: string } | null>;
  /** Notes a sent file on the show. `agoMs`: how long ago it began. */
  finish(userId: string, file: VoiceFile & { readonly uploadId: string; readonly agoMs: number; readonly durationMs: number }): Promise<boolean>;
  discard(replayId: string): Promise<boolean>;
}

export interface ReplayVoiceRouteServices<TBindings> {
  readonly resolveReplayVoice?: (bindings: TBindings) => ReplayVoiceRuntime | null;
}

const channelId = z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/);
const id = z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/);
/** The longest a file or the wait to send it could be: a week, far past any setting. */
const LONGEST_MS = 604_800_000;
const headers = { "cache-control": "no-store" };
const unavailable = (): Response => jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
const refused = (): Response => jsonError(409, "STUDIO_STATE", "Studio state changed");

/**
 * Sending the DJ's voice for a replay: the DJ's browser records it in short files and sends each straight to storage.
 * Only the show's host, while it is on or just after.
 */
export function createReplayVoiceRoutes<TBindings>(services?: ReplayVoiceRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  const voice = (bindings: TBindings) => services?.resolveReplayVoice?.(bindings) ?? null;
  return [
    defineRoute({
      method: "GET",
      path: "/api/studio/replays/voice",
      auth: { mode: "required" },
      authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
      rateLimit: routeRateLimit("studio.replays.voice"),
      inputSchema: z.object({ channelId: channelId.default("default") }),
      handler: async ({ bindings, principal, input }) => {
        const runtime = voice(bindings);
        if (principal === null) return unavailable();
        // No storage: there is nothing to record into.
        const show = runtime === null ? { replayId: null } : await runtime.show(principal.userId, input.channelId);
        return Response.json({ ok: true, ...show }, { headers });
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/studio/replays/voice/upload",
      auth: { mode: "required" },
      authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
      rateLimit: routeRateLimit("studio.replays.voice"),
      inputSchema: z.object({ channelId, replayId: id, bytes: z.number().int().min(1), contentType: z.enum(["audio/webm", "audio/mp4", "audio/ogg"]) }),
      handler: async ({ bindings, principal, input }) => {
        const runtime = voice(bindings);
        if (runtime === null || principal === null) return unavailable();
        const link = await runtime.reserve(principal.userId, input);
        return link === null ? refused() : Response.json({ ok: true, ...link }, { headers });
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/studio/replays/voice/finish",
      auth: { mode: "required" },
      authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
      rateLimit: routeRateLimit("studio.replays.voice"),
      inputSchema: z.object({ channelId, replayId: id, uploadId: id, agoMs: z.number().int().min(0).max(LONGEST_MS), durationMs: z.number().int().min(1).max(LONGEST_MS) }),
      handler: async ({ bindings, principal, input }) => {
        const runtime = voice(bindings);
        if (runtime === null || principal === null) return unavailable();
        return (await runtime.finish(principal.userId, input)) ? Response.json({ ok: true }, { headers }) : refused();
      },
    }),
  ];
}
