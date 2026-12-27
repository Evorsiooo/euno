import type { TrackSelector } from "../core";
import type { AuditAction, Database, FinishItem, FinishResult, JoinDescriptor, Permission, PlayedTrack, PlaylistDraft, RoomMember, SessionPrincipal, StartFile, StartResult } from "../platform/contracts";
import type { RateLimitValue, SettingsGroup } from "../platform/settings/fields";
import type { CoordinatorRateLimitPolicy, RegisteredRoute } from "../worker/http/defineRoute";
import type { ModuleManifest } from "./types";

/** A change to what plays next that only the DJ on air makes. */
export type QueueChange =
  | { readonly type: "autodj.skip" | "autodj.pause" | "autodj.resume"; readonly payload: Record<string, never> }
  | { readonly type: "autodj.remove"; readonly payload: { readonly itemId: string } }
  | { readonly type: "autodj.move"; readonly payload: { readonly itemId: string; readonly direction: "up" | "down" | "top" } };

/** The station's running order, for a module that puts songs on it. */
export interface ModuleQueue {
  /** The DJ's show live on the channel: `desk` when they mix on the decks, which no queue reaches. Null off air. */
  show(channelId: string): Promise<null | "voice" | "desk">;
  /** Adds a library song after the music already planned, so nothing a listener has heard of moves. False when it could not. */
  append(channelId: string, trackId: string): Promise<boolean>;
  /** The DJ on air puts a song next. `not_yours`: somebody else holds the show. `desk`: the decks are on. */
  playNext(channelId: string, trackId: string, userId: string): Promise<"ok" | "not_yours" | "desk" | "unavailable">;
  /** The DJ on air skips, pauses or rearranges what plays next, as their own Studio screen does. */
  change(channelId: string, change: QueueChange, userId: string): Promise<"ok" | "off_air" | "not_yours" | "desk" | "unavailable">;
}

/** The live show's voice room, for a module that brings someone into it (call-ins). */
export interface ModuleVoice {
  /** The running show, or null. `providerId` is its voice service, null while it cannot take another voice. */
  readonly show: () => Promise<{ readonly id: string; readonly providerId: string | null } | null>;
  /** Whether this account runs the live show. A module asks before it lets a DJ act on it. */
  readonly runs: (userId: string) => Promise<boolean>;
  /** A join that lets this person speak in the running show, or null when there is none to give. */
  readonly join: (participantId: string) => Promise<JoinDescriptor | null>;
  readonly remove: (providerId: string, roomRef: string, member: RoomMember) => Promise<void>;
  readonly setMuted: (providerId: string, roomRef: string, member: RoomMember, muted: boolean) => Promise<void>;
}

/** Adding music the way the Library's upload screen does, for a module that brings it in from elsewhere. */
export interface ModuleIngest {
  /** Whether a locally stored account may still add music: it exists and is an administrator. */
  isAdmin(userId: string): Promise<boolean>;
  /** Writes one audit log line under an account, for a change made without a sign-in. Never throws. */
  record(userId: string, action: AuditAction, target: string): Promise<void>;
  /** Whether the account is stored here at all (a sign-in from another site is not). */
  isLocalAccount(userId: string): Promise<boolean>;
  limits(): Promise<{ readonly maxFilesPerRequest: number; readonly maxUploadBytes: number; readonly maxTrackMs: number; readonly maxTagLength: number; readonly maxTracksPerChange: number }>;
  /** Null when the host has no object storage. */
  start(userId: string, files: readonly StartFile[]): Promise<readonly StartResult[] | null>;
  finish(userId: string, items: readonly FinishItem[]): Promise<readonly FinishResult[] | null>;
  playlists(): Promise<readonly { readonly id: string; readonly name: string }[]>;
  createPlaylist(draft: PlaylistDraft): Promise<{ readonly result: "done"; readonly id: string } | { readonly result: "invalid" | "limit" | "fallback_taken" | "not_found" }>;
  addTracks(playlistId: string, trackIds: readonly string[]): Promise<{ readonly result: "done"; readonly added: number } | { readonly result: "invalid" | "limit" | "not_found" }>;
}

/** Keeps a secret a module must store, such as an address with a token in it, unreadable in the database. */
export interface ModuleVault {
  seal(value: string): Promise<string>;
  /** Null when it cannot be opened, for example after the server's secret changed. */
  unseal(sealed: string): Promise<string | null>;
}

/** An account and what it has allowed somebody to do in its name. */
export interface ModuleActor {
  readonly userId: string;
  readonly scopes: readonly Permission[];
}

/**
 * The app's own routes, used in the name of an account: the same checks, limits and audit entries as on screen,
 * held to the actor's scopes, and marked as made by AI in the Audit log.
 */
export interface ModuleApi {
  /** The account as it is now, held to the scopes. Null when it is gone. */
  account(actor: ModuleActor): Promise<SessionPrincipal | null>;
  call(
    bindings: unknown,
    actor: ModuleActor,
    request: { readonly method: "GET" | "POST" | "PUT"; readonly origin: string; readonly path: string; readonly input?: Readonly<Record<string, unknown>> },
  ): Promise<{ readonly status: number; readonly body: unknown }>;
  /** Notes a change that did not go through a route. `person`: they pressed a button themselves, so it is not marked AI. */
  record(actor: ModuleActor, entry: { readonly action: AuditAction; readonly target: string | null }, by?: "person"): Promise<void>;
}

/**
 * What the app hands a module's code. Each module gets its own, cut down to its manifest's `needs` and `connects`
 * (`worker/moduleAccess.ts`): the database reaches only its own tables, and the rest throws unless asked for.
 */
export interface ModuleContext {
  readonly database: Database;
  /** Null when no voice service is set up. */
  readonly voice: ModuleVoice | null;
  /**
   * A short-lived key for whoever sent a request: a hash of their network address that changes every
   * day (ADR 0004; use this and do not store the address a request carries). Anything that must last longer
   * needs an id of its own.
   */
  readonly senderKey: (request: Request) => Promise<string>;
  /** Title and artist of Library tracks. An id that is not in the Library is left out. */
  readonly describeTracks: (ids: readonly string[]) => Promise<ReadonlyMap<string, { readonly title: string; readonly artist: string }>>;
  /** Changes when the account's password does, so something allowed before can be ended. Null when it is gone. */
  readonly passwordStamp: (userId: string) => Promise<string | null>;
  /** The sign-in name of an account, or null when it is gone. */
  readonly describeUser: (id: string) => Promise<string | null>;
  /** The title of a replay, or null when there is none. */
  readonly describeReplay: (id: string) => Promise<string | null>;
  /** The saved values of one of the module's own settings groups, or its defaults. */
  readonly readSettings: <T>(group: SettingsGroup<T>) => Promise<T>;
  readonly queue: ModuleQueue;
  readonly ingest: ModuleIngest;
  readonly vault: ModuleVault;
  readonly app: ModuleApi;
  /** For any address a person typed: never `fetch`, which on some hosts reaches the private network. */
  readonly fetchPublic: (url: string, init: RequestInit) => Promise<Response>;
  /** The cover pictures of Library tracks. A track without one is left out. */
  readonly coverUrls: (ids: readonly string[]) => Promise<ReadonlyMap<string, string>>;
  /** True when optional writes of this size should be skipped: the database is near a usage limit. */
  readonly busy: (costs: Readonly<Record<string, number>>) => Promise<boolean>;
  /** What the switched-on modules offer each other. Ask when needed, not at start: the switches can change. */
  readonly signals: () => Promise<ModuleSignals>;
  /** The ids of the modules at work now: switched on, along with what they need. */
  readonly activeModules: () => Promise<readonly string[]>;
  /** Saves a module's own settings, for a button that fills in a ready-made set. */
  readonly writeSettings: <T>(group: SettingsGroup<T>, value: T) => Promise<void>;
  readonly library: ModuleLibrary;
  /** What the station played in `[fromUtcMs, beforeUtcMs)`, newest first, jingles left out. */
  readonly played: (channelId: string, fromUtcMs: number, beforeUtcMs: number, limit: number) => Promise<readonly PlayedTrack[]>;
}

export interface ModuleTrack {
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  /** Taken off the air: never played to listeners until put back. */
  readonly blocked: boolean;
}

/** The little a module may know and change about tracks. */
export interface ModuleLibrary {
  /** By track id; a track no longer in the Library is absent. */
  readonly tracks: (ids: readonly string[]) => Promise<ReadonlyMap<string, ModuleTrack>>;
  /** Takes a track off the air, or puts it back. False when there is no such track. It also leaves what is about to play. */
  readonly setBlocked: (id: string, blocked: boolean) => Promise<boolean>;
}

/** One filling of the running order: when, and which tracks it may pick from. */
export interface AutoDjFill {
  readonly nowUtcMs: number;
  readonly trackIds: readonly string[];
}

/** How a module changes what the Auto-DJ picks. Asked each time the running order is filled. */
export interface AutoDjAdjustment {
  /** How far back `selectNextTrack` needs the play history. */
  readonly historyMs?: number;
  wrap(selector: TrackSelector): TrackSelector;
}

/** How many were listening during one stretch of time. */
export interface AudiencePoint {
  readonly startUtcMs: number;
  readonly seconds: number;
  readonly listeners: number;
}

/**
 * Data one module gives another. Modules may not import each other, so this is the whole contract between them.
 */
export interface ModuleSignals {
  readonly audience?: {
    /** Stretches that start in `[fromUtcMs, toUtcMs)`, oldest first; a stretch nobody listened in is absent. */
    points(channelId: string, fromUtcMs: number, toUtcMs: number): Promise<readonly AudiencePoint[]>;
    /**
     * Listener-seconds in the hour from this time of day on each of the past days, all days together, and in the whole
     * last day. One read however many days.
     */
    hourAndDay(channelId: string, nowUtcMs: number, days: number): Promise<{ readonly hourSeconds: number; readonly daySeconds: number }>;
  };
  /** Likes and dislikes of those of these tracks that have any. */
  readonly trackScores?: (trackIds: readonly string[]) => Promise<ReadonlyMap<string, { readonly likes: number; readonly dislikes: number }>>;
}

export interface ModuleMigration {
  /** `<module id>/<number>_<name>`, for example `reactions/0001_create`. Each module numbers its own. */
  readonly tag: string;
  /** One or more statements, separated by `--> statement-breakpoint`. */
  readonly sql: string;
}

export interface ServerModule {
  readonly manifest: ModuleManifest;
  /**
   * The module's tables, oldest first. Never edit a released one; add the next. Tables are named
   * after the module (`reactions_...`) and stay in place when the module is switched off.
   */
  readonly migrations?: readonly ModuleMigration[];
  /**
   * Every number an admin may tune, request limits included. Its key is `module-<id>`. The app
   * gives it admin read and save routes and a form on the Modules page.
   */
  readonly settings?: SettingsGroup<object>;
  /**
   * Paths outside `manifest.apiPrefix` that a standard fixes. Only `/mcp` and `/.well-known/oauth-*` are allowed.
   */
  readonly outside?: readonly string[];
  /**
   * Built with `defineRoute`, every path under `manifest.apiPrefix` or in `outside`. They answer "Not found"
   * while the module is off.
   */
  routes?<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[];
  /**
   * Work that nothing asks for by name, such as noticing that the song changed. There is no timer: it runs, after
   * the answer, when a request under one of these paths has been answered while the module is on. It must keep
   * itself cheap and rare, and must not throw.
   */
  readonly background?: {
    readonly paths: readonly string[];
    create(context: ModuleContext): () => Promise<void>;
  };
  /** What this module offers to other modules while it is on. */
  signals?(context: ModuleContext): ModuleSignals;
  /**
   * Routes of this module that are a way of listening (a caller's way into the voice room, say), so `mayListen`
   * is asked on them too. Every path is under `manifest.apiPrefix`.
   */
  readonly listeningPaths?: readonly string[];
  /** Whether this request may listen; asked on the public listening routes while the module is on. */
  mayListen?(context: ModuleContext, request: Request): Promise<boolean>;
  /** Changes how the Auto-DJ picks while this module is on; null for no change. */
  autoDj?(context: ModuleContext, fill: AutoDjFill): Promise<AutoDjAdjustment | null>;
}

/**
 * The request limit of a module route: `field` is a `rate()` field of the module's settings group,
 * so the admin can change it like any other.
 */
export function moduleRateLimit<F extends string>(
  moduleId: string,
  group: SettingsGroup<Readonly<Record<F, RateLimitValue>>>,
  field: F,
): CoordinatorRateLimitPolicy {
  return { mode: "coordinator", scope: `module:${moduleId}:${field}`, ...group.defaults[field] };
}
