import { z } from "zod";
import { hasPermission, type Replay, type ReplayDeskEvent, type ReplayEdit, type SessionPrincipal } from "../../platform/contracts";
import type { SettingsOf } from "../../platform/settings";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";
import type { ReplayVoiceRouteServices, ReplayVoiceRuntime } from "./replayVoice";

export interface ShowStart {
  readonly channelId: string;
  readonly userId: string;
  readonly title: string;
}

export interface ReplayRuntime {
  /** The first three keep the record of live shows. They never throw: the show matters more. */
  started(show: ShowStart): Promise<void>;
  ended(channelId: string): Promise<void>;
  seen(channelId: string, userId: string): Promise<void>;
  /** Keeps what was done at the desk, so the replay can do it again. Never throws. */
  desk(channelId: string, seq: number, atUtcMs: number, event: Omit<ReplayDeskEvent, "atMs">): Promise<void>;
  /** Closes shows whose DJ went away without ending them. */
  closeLapsed(channelId: string): Promise<void>;
  settings(): Promise<SettingsOf<"replays">>;
  list(channelId: string, hostUserId: string | null, limit: number, beforeUtcMs: number): Promise<readonly Replay[]>;
  get(id: string): Promise<Replay | null>;
  edit(id: string, edit: ReplayEdit): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface ReplayRouteServices<TBindings> {
  readonly resolveReplays?: (bindings: TBindings) => ReplayRuntime | null;
}

const channelId = z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/);
const target = z.object({ channelId, id: z.string().trim().min(1).max(64) });
const listSchema = z.object({ channelId: channelId.default("default"), before: z.coerce.number().int().min(0).optional() });
const editSchema = target.extend({
  title: z.string().trim().optional(),
  description: z.string().trim().optional(),
  published: z.boolean().optional(),
  allowJumping: z.boolean().optional(),
});

const unavailable = (): Response => jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");
const notFound = (): Response => jsonError(404, "NOT_FOUND", "Not found");
const headers = { "cache-control": "no-store" };

/** A DJ works on their own replays; an admin on everyone's. */
const seesAll = (principal: SessionPrincipal): boolean => principal.role === "admin";

/** The replay, if it is on that channel and this person may work on it. */
async function ownReplay(replays: ReplayRuntime, principal: SessionPrincipal | null, input: { readonly channelId: string; readonly id: string }): Promise<Replay | null> {
  await replays.closeLapsed(input.channelId);
  const replay = await replays.get(input.id);
  if (replay === null || principal === null || replay.channelId !== input.channelId) return null;
  return seesAll(principal) || replay.hostUserId === principal.userId ? replay : null;
}

/** What the Studio shows of a replay: no account ids. */
const view = (replay: Replay) => ({
  id: replay.id,
  title: replay.title,
  description: replay.description,
  hostName: replay.hostName,
  startedAtUtcMs: replay.startedAtUtcMs,
  endedAtUtcMs: replay.endedAtUtcMs,
  published: replay.published,
  allowJumping: replay.allowJumping,
});

/** Only the fields that were sent. */
const changes = ({ title, description, published, allowJumping }: z.infer<typeof editSchema>): ReplayEdit => ({
  ...(title === undefined ? {} : { title }),
  ...(description === undefined ? {} : { description }),
  ...(published === undefined ? {} : { published }),
  ...(allowJumping === undefined ? {} : { allowJumping }),
});

async function applyEdit(replays: ReplayRuntime, replay: Replay, input: z.infer<typeof editSchema>): Promise<Response> {
  const limits = await replays.settings();
  if ((input.title?.length ?? 0) > limits.maxTitleLength || (input.description?.length ?? 0) > limits.maxDescriptionLength) {
    return jsonError(400, "INVALID_INPUT", "Invalid request parameters");
  }
  // A show that is still on cannot be published.
  if (input.published === true && replay.endedAtUtcMs === null) return jsonError(409, "STUDIO_STATE", "Studio state changed");
  await replays.edit(replay.id, changes(input));
  return Response.json({ ok: true }, { headers });
}

/** Voice files go first, a few per request; `more` asks the Studio to send the same request again. */
async function removeReplay(replays: ReplayRuntime, voice: ReplayVoiceRuntime | null, replay: Replay): Promise<Response> {
  // Gone from the public page before any of it is taken apart.
  if (replay.published) await replays.edit(replay.id, { published: false });
  if (voice !== null && !(await voice.discard(replay.id))) return Response.json({ ok: true, more: true }, { headers });
  await replays.remove(replay.id);
  return Response.json({ ok: true }, { headers });
}

/** The Studio's replays: list, edit (with publish and unpublish) and delete. */
export function createReplayRoutes<TBindings>(services?: ReplayRouteServices<TBindings> & ReplayVoiceRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "GET",
      path: "/api/studio/replays",
      auth: { mode: "required" },
      authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
      rateLimit: routeRateLimit("studio.replays.read"),
      inputSchema: listSchema,
      handler: async ({ bindings, principal, input }) => {
        const replays = services?.resolveReplays?.(bindings) ?? null;
        if (replays === null || principal === null) return unavailable();
        await replays.closeLapsed(input.channelId);
        const { listPageSize, maxTitleLength, maxDescriptionLength } = await replays.settings();
        const rows = await replays.list(input.channelId, seesAll(principal) ? null : principal.userId, listPageSize + 1, input.before ?? Number.MAX_SAFE_INTEGER);
        const page = rows.slice(0, listPageSize);
        return Response.json({ ok: true, replays: page.map(view), next: rows.length > listPageSize ? (page.at(-1)?.startedAtUtcMs ?? null) : null, limits: { title: maxTitleLength, description: maxDescriptionLength } }, { headers });
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/studio/replays/update",
      auth: { mode: "required" },
      authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
      rateLimit: routeRateLimit("studio.replays.write"),
      inputSchema: editSchema,
      audit: () => ({ action: "replay.edit", target: null }),
      handler: async ({ bindings, principal, input }) => {
        const replays = services?.resolveReplays?.(bindings) ?? null;
        if (replays === null) return unavailable();
        const replay = await ownReplay(replays, principal, input);
        return replay === null ? notFound() : applyEdit(replays, replay, input);
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/studio/replays/delete",
      auth: { mode: "required" },
      authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
      rateLimit: routeRateLimit("studio.replays.write"),
      inputSchema: target,
      audit: () => ({ action: "replay.delete", target: null }),
      handler: async ({ bindings, principal, input }) => {
        const replays = services?.resolveReplays?.(bindings) ?? null;
        if (replays === null) return unavailable();
        const replay = await ownReplay(replays, principal, input);
        if (replay === null) return notFound();
        // A show that is still on keeps its record.
        if (replay.endedAtUtcMs === null) return jsonError(409, "STUDIO_STATE", "Studio state changed");
        return removeReplay(replays, services?.resolveReplayVoice?.(bindings) ?? null, replay);
      },
    }),
  ];
}
