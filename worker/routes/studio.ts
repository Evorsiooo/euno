import { z } from "zod";
import { hasPermission } from "../../platform/contracts";
import { LOUDNESS_GROUP, STUDIO_PROTOCOL_GROUP, type SettingsOf } from "../../platform/settings";
import { STUDIO_DEFAULTS_GROUP } from "../../platform/settings/studioDefaultsGroup";
import { computeLoudnessAdjustment } from "../../core/automix/loudness";
import { deskDelaySeconds, isDeskChange } from "../../core/studio/deskDelay";
import { routeRateLimit } from "./rateLimitSeed";
import type { TimelineRouteServices } from "./timeline";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import type { SettingsRouteServices } from "./settings";
import type { LibraryRouteServices, LibraryRuntime } from "./library";
import type { ReplayRouteServices, ReplayRuntime } from "./replays";
import type { StudioCommand } from "../../core/studio/protocolTypes";
import { isQueueCommand, studioCommandEffectiveAtUtcMs, type StudioSnapshot } from "../../core/studio/snapshot";

/** One command from the DJ who says they hold lease `epoch` of `channelId`. */
export interface StudioSubmitInput {
  readonly channelId: string;
  readonly holderId: string;
  readonly epoch: number;
  readonly sessionId: string | undefined;
  /** What the browser sent. The server replaces its channel, sender, sequence number and time. */
  readonly rawCommand: Readonly<Record<string, unknown>>;
}

/** Why a command was not applied. The route turns each into one generic answer. */
export type StudioSubmitOutcome =
  | { readonly status: "ok"; readonly seq: number; readonly sessionId: string; readonly command: StudioCommand }
  /** The command is malformed or breaks a limit. */
  | { readonly status: "invalid" }
  /** The sender does not hold the lease now, or holds an older epoch. */
  | { readonly status: "not_holder" }
  /** There is no live session, the session id is not the current one, or a broadcast is already live. */
  | { readonly status: "state" }
  /** Other requests kept changing the session. */
  | { readonly status: "busy" };

/** The studio state a listener or DJ browser gets: no account ids, no mic or headphone state. */
export type StudioSyncOutcome =
  | { readonly status: "none"; readonly nextPollSeconds: number }
  | {
      readonly status: "ok";
      readonly sessionId: string;
      readonly live: boolean;
      readonly lastSeq: number;
      readonly snapshot: StudioSnapshot;
      /** The latest public commands, oldest first. Numbers may have gaps: private commands are left out. */
      readonly commands: readonly StudioCommand[];
      readonly nextPollSeconds: number;
    };

/** The studio session operations the routes use. The host supplies the implementation (`worker/studioSessions.ts`), which logs failure detail itself and throws on failure. */
export interface StudioSessions {
  submit(input: StudioSubmitInput): Promise<StudioSubmitOutcome>;
  sync(channelId: string): Promise<StudioSyncOutcome>;
}

/** What the studio command and sync routes need, supplied by the host entry. */
export interface StudioSessionRouteServices<TBindings> extends TimelineRouteServices<TBindings>, SettingsRouteServices<TBindings>, LibraryRouteServices<TBindings>, ReplayRouteServices<TBindings> {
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

const syncSchema = z.object({ channelId: channelIdSchema });

const unavailable = (): Response => jsonError(503, "SERVICE_UNAVAILABLE", "Studio unavailable");

/** Skip and queue commands change the Auto-DJ timeline; listeners get the change by reading it again. */
async function changeQueue<TBindings>(services: StudioSessionRouteServices<TBindings> | undefined, bindings: TBindings, channelId: string, command: StudioCommand): Promise<boolean> {
  if (!isQueueCommand(command)) return true;
  const autoDj = services?.resolveAutoDj?.(bindings) ?? null;
  // A host without Auto-DJ has no timeline to change.
  if (autoDj === null) return true;
  try {
    const settings = (await services?.resolveSettings?.(bindings)?.get("studioProtocol")) ?? STUDIO_PROTOCOL_GROUP.defaults;
    await autoDj.change(channelId, command, settings.queueDelaySeconds * 1_000);
    return true;
  } catch (error) {
    console.error("queue change failed", error);
    return false;
  }
}

/** A show that starts or ends is noted, for its replay. */
async function noteShow<TBindings>(services: StudioSessionRouteServices<TBindings> | undefined, bindings: TBindings, channelId: string, userId: string, command: StudioCommand): Promise<void> {
  const replays = services?.resolveReplays?.(bindings) ?? null;
  if (replays === null) return;
  if (command.type === "broadcast.start") await replays.started({ channelId, userId, title: command.payload.title ?? "" });
  else if (command.type === "broadcast.end") await replays.ended(channelId);
  else if (isDeskChange(command.type)) await noteDesk(replays, services?.resolveLibrary?.(bindings) ?? null, channelId, command);
}

/** The tags are kept with a load, so the replay names the track even after it left the Library. */
async function noteDesk(replays: ReplayRuntime, library: LibraryRuntime | null, channelId: string, command: StudioCommand): Promise<void> {
  const track = command.type === "deck.load" ? await library?.track?.(command.payload.trackId).catch(() => null) : null;
  const tags = track ? { track: { title: track.title, artist: track.artist, durationMs: track.durationMs, integratedLufs: track.integratedLufs } } : {};
  await replays.desk(channelId, command.seq, studioCommandEffectiveAtUtcMs(command), { type: command.type, payload: { ...command.payload }, ...tags });
}

type SyncAnswer = Extract<StudioSyncOutcome, { readonly status: "ok" }> & { readonly deskTracks?: Readonly<Record<string, DeskTrack>>; readonly deskHoldMs?: number | null; readonly deskDelayMs?: number; readonly deskDriftMs?: number };

async function accepted<TBindings>(
  services: StudioSessionRouteServices<TBindings> | undefined,
  bindings: TBindings,
  channelId: string,
  userId: string,
  outcome: Extract<StudioSubmitOutcome, { readonly status: "ok" }>,
): Promise<Response> {
  await noteShow(services, bindings, channelId, userId, outcome.command);
  if (!(await changeQueue(services, bindings, channelId, outcome.command))) return unavailable();
  return Response.json({ ok: true, seq: outcome.seq, sessionId: outcome.sessionId });
}

/** Listeners without the live voice play the jingle themselves, so each pad press handed out says where its file is. */
async function withJingleAddresses(library: LibraryRuntime, outcome: SyncAnswer): Promise<SyncAnswer> {
  const ids = outcome.commands.flatMap((command) => (command.type === "soundboard.trigger" ? [command.payload.clipTrackId] : []));
  if (ids.length === 0) return outcome;
  // Without the addresses the rest of the answer still matters: queue changes travel with it.
  const urls = await library.audioUrls([...new Set(ids)]).catch(() => null);
  if (urls === null) return outcome;
  const commands = outcome.commands.map((command) => {
    const url = command.type === "soundboard.trigger" ? urls.get(command.payload.clipTrackId) : undefined;
    return command.type === "soundboard.trigger" && url !== undefined ? { ...command, payload: { ...command.payload, url } } : command;
  });
  return { ...outcome, commands };
}

/** What a listener's player needs of a track on a desk deck, by track id. */
export type DeskTrack = { readonly url: string; readonly title: string; readonly artist: string; readonly durationMs: number; /** Evens this track out with the rest of the station. */ readonly gainDb: number };

type DeskSettings = { readonly loudness: SettingsOf<"loudness">; readonly holdMs: number | null; readonly delayMs: number; readonly driftMs: number };

/** The tracks on the decks, and those about to be put there, so listeners can play them themselves. */
async function withDeskTracks(library: LibraryRuntime, settings: () => Promise<DeskSettings>, outcome: SyncAnswer): Promise<SyncAnswer> {
  if (!outcome.live) return outcome;
  const loaded = outcome.commands.flatMap((command) => (command.type === "deck.load" ? [command.payload.trackId] : []));
  const { A, B } = outcome.snapshot.decks;
  // The two decks and the newest loads: a long run of loads never makes this a long run of look-ups.
  const ids = [...new Set([A.trackId, B.trackId, ...loaded.slice(-2)].filter((id) => id !== null))];
  if (ids.length === 0 || library.track === undefined) return outcome;
  const urls = await library.audioUrls(ids).catch(() => null);
  if (urls === null) return outcome;
  const lookUp = library.track.bind(library);
  const found = await Promise.all(ids.map((id) => lookUp(id).catch(() => null)));
  const { loudness, holdMs, delayMs, driftMs } = await settings();
  const deskTracks = Object.fromEntries(
    found.flatMap((track) => {
      const url = track ? urls.get(track.id) : undefined;
      return track && url !== undefined ? [[track.id, { url, title: track.title, artist: track.artist, durationMs: track.durationMs, gainDb: computeLoudnessAdjustment({ ...loudness, integratedLufs: track.integratedLufs }).gainDb }]] : [];
    }),
  );
  return { ...outcome, deskTracks, deskHoldMs: holdMs, deskDelayMs: delayMs, deskDriftMs: driftMs };
}

/** The sync answer with the addresses of the files listeners are asked to play. */
async function withAddresses<TBindings>(
  services: StudioSessionRouteServices<TBindings> | undefined,
  bindings: TBindings,
  outcome: StudioSyncOutcome,
): Promise<StudioSyncOutcome> {
  const library = services?.resolveLibrary?.(bindings) ?? null;
  if (outcome.status !== "ok" || library === null) return outcome;
  const settings = async (): Promise<DeskSettings> => {
    const stored = services?.resolveSettings?.(bindings);
    const [loudness, studio, protocol] = await Promise.all([stored?.get("loudness"), stored?.get("studioDefaults"), stored?.get("studioProtocol")]);
    const desk = protocol ?? STUDIO_PROTOCOL_GROUP.defaults;
    const air = studio ?? STUDIO_DEFAULTS_GROUP.defaults;
    // Dead-air protection switched off: listeners stay with a silent desk until the DJ does something.
    return { loudness: loudness ?? LOUDNESS_GROUP.defaults, holdMs: air.deadAirEnabled ? air.deadAirSeconds * 1_000 : null, delayMs: deskDelaySeconds(desk) * 1_000, driftMs: desk.deskDriftMs };
  };
  return withDeskTracks(library, settings, await withJingleAddresses(library, outcome));
}

/** `GET /api/studio/queue`: what plays now and next, for the live DJ. Never cached. */
function queueRoute<TBindings>(services: StudioSessionRouteServices<TBindings> | undefined): RegisteredRoute<TBindings> {
  return defineRoute({
    method: "GET",
    path: "/api/studio/queue",
    auth: { mode: "required" },
    authorize: ({ principal, input }) => hasPermission(principal, "studio:control", input.channelId),
    rateLimit: routeRateLimit("studio.queue"),
    inputSchema: syncSchema,
    handler: async ({ bindings, input }) => {
      const autoDj = services?.resolveAutoDj?.(bindings) ?? null;
      if (autoDj === null) return unavailable();
      try {
        const settings = (await services?.resolveSettings?.(bindings)?.get("studioProtocol")) ?? STUDIO_PROTOCOL_GROUP.defaults;
        const queue = await autoDj.queue(input.channelId, settings.queueDelaySeconds * 1_000);
        return Response.json({ ok: true, ...queue }, { headers: { "cache-control": "no-store" } });
      } catch (error) {
        console.error("queue read failed", error);
        return unavailable();
      }
    },
  });
}

/**
 * Studio command and sync routes. A DJ who holds the channel's lease sends commands; the server
 * checks the lease and its epoch, numbers each command and stamps its time, and keeps the bounded
 * log. Anyone can read the current state (`GET /api/studio/sync`) and follow by polling, waiting
 * `nextPollSeconds` between reads. The answer depends on the channel only, so one stored copy serves every listener. Every failure answers a short generic text.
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
            return accepted(services, bindings, input.channelId, principal.userId, outcome);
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
    queueRoute(services),
    defineRoute({
      method: "GET",
      path: "/api/studio/sync",
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: {
        mode: "cacheable-read",
        cacheControl: `public, max-age=${STUDIO_PROTOCOL_GROUP.defaults.syncCacheSeconds}`,
        cacheKeyParams: ["channelId"],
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
          outcome = await withAddresses(services, bindings, await studio.sync(input.channelId));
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
