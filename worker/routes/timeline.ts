import { z } from "zod";
import type { ScheduledTimelineItem } from "../../core";
import type { QueueCommand } from "../../core/studio/snapshot";
import { SERVER_GROUP, publicCacheControl } from "../../platform/settings";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import type { SettingsRouteServices } from "./settings";

/** What a listener's player needs: the items on air or coming up, and what it may show about each track. */
export interface PublicTimeline {
  readonly serverTimeUtcMs: number;
  /** A live DJ paused the music: an empty list then does not mean the station is off air. */
  readonly paused?: boolean;
  readonly items: readonly ScheduledTimelineItem[];
  /** By track id. Jingles hidden by Jingle Mode are left out. */
  readonly tracks: Readonly<Record<string, { readonly title: string; readonly artist: string; readonly album: string; readonly coverUrl: string | null }>>;
}

/** One upcoming track as the live DJ sees it, jingles included. */
export interface QueueEntry {
  readonly itemId: string;
  readonly title: string;
  readonly artist: string;
  /** The track's picture, when it has one. */
  readonly coverUrl: string | null;
  readonly startUtcMs: number;
  readonly durationMs: number;
  /** Ms after `startUtcMs` when the singing starts and when the outro begins; null when not set. */
  readonly introEndsInMs: number | null;
  readonly outroStartsInMs: number | null;
  /** It can still be moved or removed. */
  readonly changeable: boolean;
}

export interface DjQueue {
  readonly serverTimeUtcMs: number;
  readonly paused: boolean;
  /** The pause is on its way: listeners still hear the music. */
  readonly pausing?: boolean;
  /** The track on air first, when there is one. */
  readonly items: readonly QueueEntry[];
}

/** What the timeline route needs from the host (built in `worker/autoDj.ts`). */
export interface AutoDjRuntime {
  /** Takes deleted tracks off every channel's timeline. */
  drop?(trackIds: readonly string[]): Promise<void>;
  timeline(channelId: string): Promise<PublicTimeline>;
  /** Brings the timeline and the now-playing row up to date. */
  refresh(channelId: string): Promise<void>;
  queue(channelId: string, delayMs: number): Promise<DjQueue>;
  /** Picks again what was lined up, after a change to playlists or the schedule. */
  repick?(): Promise<void>;
  /** Carries out a DJ's skip or queue change. It takes effect `delayMs` from now. */
  change(channelId: string, command: QueueCommand, delayMs: number): Promise<void>;
}

export interface TimelineRouteServices<TBindings> {
  readonly resolveAutoDj?: (bindings: TBindings) => AutoDjRuntime | null;
}

export const channelInput = z.object({
  channelId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .default("default"),
});

/**
 * `GET /api/timeline`: the Auto-DJ timeline. Public and cached. Asking is also what keeps the timeline filled: when it
 * runs low the server picks the next tracks, once, however many people ask (ADR 0004, decision 2). Listeners never
 * choose a track.
 */
export function createTimelineRoute<TBindings>(services?: TimelineRouteServices<TBindings> & SettingsRouteServices<TBindings>): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "GET",
    path: "/api/timeline",
    auth: { mode: "public" },
    authorize: () => true,
    rateLimit: { mode: "cacheable-read", cacheControl: publicCacheControl(SERVER_GROUP.defaults), cacheKeyParams: ["channelId"] },
    inputSchema: channelInput,
    handler: async ({ bindings, input }) => {
      const runtime = services?.resolveAutoDj?.(bindings) ?? null;
      if (runtime === null) return jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
      const server = await services?.resolveSettings?.(bindings)?.get("server");
      return Response.json(
        { ok: true, ...(await runtime.timeline(input.channelId)) },
        server === undefined ? undefined : { headers: { "cache-control": publicCacheControl(server) } },
      );
    },
  });
}
