import type { Coordinator, JoinDescriptor, ParticipantRole, RoomMember } from "../platform/contracts";
import {
  VoiceTransportError,
  type SqlVoiceSessionStore,
  type StoredVoiceSession,
  type VoiceRouter,
  type VoiceSessionState,
} from "../platform/adapters/voice";
import { VOICE_GROUP, type SettingsOf } from "../platform/settings";

/** The part of the admin settings the voice shows read. */
export interface VoiceShowSettings {
  get(key: "voice"): Promise<SettingsOf<"voice">>;
}

export interface VoiceShowServiceOptions {
  readonly router: VoiceRouter;
  readonly store: SqlVoiceSessionStore;
  /** The studio lease. With it, only its holder joins as DJ, and a show's voice ends when that lease ends or is taken over. */
  readonly coordinator?: Pick<Coordinator, "getLease">;
  /** Admin settings. Without them the seed defaults apply. */
  readonly settings?: VoiceShowSettings;
  /** Receives detail for server logs. Never shown to visitors. */
  readonly log: (detail: string) => void;
  readonly nowFn?: () => number;
  readonly newId?: () => string;
}

export type DjJoinOutcome = {
  readonly join: JoinDescriptor;
  /** A second join on the next provider, to pre-warm before a switch. `null` when none is needed. */
  readonly backup: JoinDescriptor | null;
  readonly plan: "start" | "stay" | "prepare" | "switch";
};

export type ListenerOutcome =
  | { readonly status: "off" }
  | { readonly status: "paused" }
  | { readonly status: "joined"; readonly join: JoinDescriptor };

/** Two requests kept changing the same show at once. */
export class VoiceBusyError extends Error {
  constructor() {
    super("Voice is busy right now.");
    this.name = "VoiceBusyError";
  }
}

/** What every failing call of the service throws: generic text only. The detail has gone to the log. */
export class VoiceUnavailableError extends Error {
  constructor() {
    super("Voice is unavailable right now.");
    this.name = "VoiceUnavailableError";
  }
}

/**
 * Runs one live voice show per channel on top of the router: it keeps the show's state in the
 * database, issues joins for DJs and listeners, counts the use each join may cause, and ends a
 * show. State changes are compare-and-set saves, so any number of app instances can serve one
 * show. A show is over when the studio lease it started under ends or is replaced, or after `voice.sessionIdleSeconds` with no DJ join.
 */
export class VoiceShowService {
  private readonly nowFn: () => number;
  private readonly newId: () => string;

  constructor(private readonly options: VoiceShowServiceOptions) {
    this.nowFn = options.nowFn ?? Date.now;
    this.newId = options.newId ?? (() => crypto.randomUUID());
  }

  /** Runs one operation; any failure is logged with its detail and rethrown as the generic error. */
  private async logged<T>(what: string, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (err) {
      const detail =
        err instanceof VoiceTransportError ? `${err.kind}: ${err.detail}`
        : err instanceof VoiceBusyError ? "busy"
        : err instanceof Error ? `${err.name}: ${err.message}` : "unexpected error";
      this.options.log(`${what} failed: ${detail}`);
      throw new VoiceUnavailableError();
    }
  }

  private voiceSettings(): Promise<SettingsOf<"voice">> {
    return this.options.settings?.get("voice") ?? Promise.resolve(VOICE_GROUP.defaults);
  }

  /** The live show, or `null` when there is none or it is over (its rooms are then closed). */
  private async liveShow(channelId: string, idleSeconds: number): Promise<StoredVoiceSession | null> {
    const stored = await this.options.store.load(channelId);
    if (stored === null) return null;
    if (this.nowFn() - stored.updatedAtUtcMs <= idleSeconds * 1_000 && (await this.sameLease(stored.state))) return stored;
    // If another request changed the show first, this one answers "no show" once; the next request sees the current show.
    await this.retire(stored);
    return null;
  }

  private async sameLease({ channelId, leaseEpoch }: VoiceSessionState): Promise<boolean> {
    if (this.options.coordinator === undefined) return true;
    const lease = await this.options.coordinator.getLease(channelId);
    return lease !== null && lease.epoch === leaseEpoch;
  }

  /** The epoch of the DJ's own lease. A second DJ joins through `joinAsCohost`. */
  private async djLease(channelId: string, participantId: string): Promise<{ readonly leaseEpoch?: number }> {
    if (this.options.coordinator === undefined) return {};
    const lease = await this.options.coordinator.getLease(channelId);
    if (lease === null || lease.holderId !== participantId) throw new Error("the DJ does not hold the studio lease");
    return { leaseEpoch: lease.epoch };
  }

  /**
   * Removes a show and then closes its rooms. Only the version that was read is removed, so a
   * request that lost the race closes nothing and cannot delete a newer show.
   */
  private async retire(stored: StoredVoiceSession): Promise<boolean> {
    if (!(await this.options.store.remove(stored.state.channelId, stored.version))) return false;
    await this.options.router.closeRooms(stored.state);
    return true;
  }

  /** Closes rooms that a lost save opened and that no stored state refers to. */
  private async closeUnsaved(attempted: VoiceSessionState, stored: VoiceSessionState | null): Promise<void> {
    const kept = stored?.rooms ?? {};
    const orphans = Object.fromEntries(Object.entries(attempted.rooms).filter(([provider, room]) => kept[provider] !== room));
    if (Object.keys(orphans).length > 0) {
      await this.options.router.closeRooms({ ...attempted, rooms: orphans });
    }
  }

  /**
   * Gives a DJ a join, starting the show if none is live. The DJ is never paused: if every
   * provider fails the error is thrown. When the active provider is near its limit the answer
   * also carries a join on the next provider (pre-warm).
   */
  joinAsDj(channelId: string, participantId: string, role: Extract<ParticipantRole, "host" | "cohost">): Promise<DjJoinOutcome> {
    return this.logged("dj join", () => this.runDjJoin(channelId, participantId, role));
  }

  private async runDjJoin(channelId: string, participantId: string, role: Extract<ParticipantRole, "host" | "cohost">): Promise<DjJoinOutcome> {
    const lease = await this.djLease(channelId, participantId);
    const settings = await this.voiceSettings();
    const request = { participantId, role, ttlSeconds: settings.joinTtlSeconds };
    for (let attempt = 0; attempt < settings.saveAttempts; attempt += 1) {
      const stored = await this.liveShow(channelId, settings.sessionIdleSeconds);
      const start: VoiceSessionState = stored?.state ?? {
        channelId,
        sessionId: this.newId(),
        activeProviderId: null,
        usedProviderIds: [],
        rooms: {},
        ...lease,
      };
      // What the show was about to do before this join: start, stay, prepare or switch.
      const planned = (await this.options.router.plan(start)).action;
      const result = await this.options.router.join(start, request);
      if (result.kind !== "joined") {
        // A DJ is never paused; the router only returns `paused` for others. Treat it as a failure, never as silence.
        throw new VoiceTransportError("unavailable", "DJ join was paused");
      }
      const warmed = await this.warmBackup(result.state, request);
      const state = warmed.state;
      const backup = warmed.backup;
      if (await this.options.store.save(state, stored?.version ?? null, this.nowFn())) {
        await this.options.router.recordJoinUsage(result.descriptor, request.ttlSeconds);
        if (backup !== null) await this.options.router.recordJoinUsage(backup, request.ttlSeconds);
        return { join: result.descriptor, backup, plan: planned };
      }
      await this.closeUnsaved(state, stored?.state ?? null);
    }
    throw new VoiceBusyError();
  }

  /** When the show is near its provider's limit, also issues a join on the next provider (the pre-warm). */
  private async warmBackup(
    state: VoiceSessionState,
    request: { readonly participantId: string; readonly role: ParticipantRole; readonly ttlSeconds: number },
  ): Promise<{ readonly state: VoiceSessionState; readonly backup: JoinDescriptor | null }> {
    const plan = await this.options.router.plan(state);
    if (plan.action !== "prepare" || plan.backupProviderId === null) return { state, backup: null };
    const prepared = await this.prepareBackup(state, plan.backupProviderId, request);
    return prepared === null ? { state, backup: null } : { state: prepared.state, backup: prepared.descriptor };
  }

  private async prepareBackup(
    state: VoiceSessionState,
    providerId: string,
    request: { readonly participantId: string; readonly role: ParticipantRole; readonly ttlSeconds: number },
  ): Promise<{ readonly descriptor: JoinDescriptor; readonly state: VoiceSessionState } | null> {
    try {
      const result = await this.options.router.joinOn(state, providerId, request);
      return result.kind === "joined" ? { descriptor: result.descriptor, state: result.state } : null;
    } catch (err) {
      // A failed pre-warm must never cost the DJ the join they already have.
      this.options.log(`pre-warm on ${providerId} failed: ${err instanceof VoiceTransportError ? err.detail : "error"}`);
      return null;
    }
  }

  /**
   * What the live DJ's browser asks between joins: which provider the show is on, what is planned next, and whether
   * listeners are paused. A listener's join can move the show, and the DJ has to follow. Issues no join, counts no use.
   */
  djState(channelId: string, participantId: string): Promise<{ readonly activeProviderId: string | null; readonly plan: DjJoinOutcome["plan"]; readonly listenersPaused: boolean }> {
    return this.logged("dj state", async () => {
      await this.djLease(channelId, participantId);
      return this.readState(channelId);
    });
  }

  /** The same, for a co-host, who holds no lease: the caller has checked that they are in the show. */
  cohostState(channelId: string): Promise<{ readonly activeProviderId: string | null; readonly plan: DjJoinOutcome["plan"]; readonly listenersPaused: boolean }> {
    return this.logged("co-host state", () => this.readState(channelId));
  }

  private async readState(channelId: string): Promise<{ readonly activeProviderId: string | null; readonly plan: DjJoinOutcome["plan"]; readonly listenersPaused: boolean }> {
      const { sessionIdleSeconds } = await this.voiceSettings();
      const stored = await this.liveShow(channelId, sessionIdleSeconds);
      if (stored === null) return { activeProviderId: null, plan: "start" as const, listenersPaused: false };
      const plan = await this.options.router.plan(stored.state);
      return { activeProviderId: stored.state.activeProviderId, plan: plan.action, listenersPaused: plan.listenersPaused };
  }

  /** Whether `joinAsListener` would hand out a join now. Writes nothing for a live show and counts no use. */
  listenerWouldJoin(channelId: string): Promise<boolean> {
    return this.logged("listener look", async () => {
      const { sessionIdleSeconds } = await this.voiceSettings();
      const stored = await this.liveShow(channelId, sessionIdleSeconds);
      if (stored === null || stored.state.activeProviderId === null) return false;
      return !(await this.options.router.plan(stored.state)).listenersPaused;
    });
  }

  /**
   * Gives a second DJ a join in the running show. A co-host never starts or keeps a show: without one there is nothing
   * to join. Like the DJ they are not paused for budget, and their whole join is counted.
   */
  joinAsCohost(channelId: string, participantId: string): Promise<ListenerOutcome> {
    return this.logged("co-host join", () => this.runGuestJoin(channelId, participantId, "cohost"));
  }

  /** A caller the DJ put on air: like a co-host they may speak, and their whole join is counted. */
  joinAsCaller(channelId: string, participantId: string): Promise<ListenerOutcome> {
    return this.logged("caller join", () => this.runGuestJoin(channelId, participantId, "guest"));
  }

  /** The running show, or null. `providerId` is null while it cannot take another voice. */
  currentShow(channelId: string): Promise<{ readonly id: string; readonly providerId: string | null } | null> {
    return this.logged("live look", async () => {
      const { sessionIdleSeconds } = await this.voiceSettings();
      const stored = await this.liveShow(channelId, sessionIdleSeconds);
      if (stored === null || stored.state.activeProviderId === null) return null;
      const paused = (await this.options.router.plan(stored.state)).listenersPaused;
      return { id: stored.state.sessionId, providerId: paused ? null : stored.state.activeProviderId };
    });
  }

  /** The voice providers that are set up on this host. */
  providerIds(): readonly string[] {
    return this.options.router.providerIds();
  }

  /** Puts someone out of one of the show's rooms. Never throws for a provider that cannot. */
  removeFrom(providerId: string, roomRef: string, member: RoomMember): Promise<void> {
    return this.logged("remove", () => this.options.router.remove(providerId, roomRef, member));
  }

  /** Stops or allows someone's sound in one of the show's rooms. Never throws for a provider that cannot. */
  setMuted(providerId: string, roomRef: string, member: RoomMember, muted: boolean): Promise<void> {
    return this.logged("mute", () => this.options.router.setMuted(providerId, roomRef, member, muted));
  }

  /** Gives a listener a join if a show is live and its provider has room; otherwise says why not. */
  joinAsListener(channelId: string, participantId: string): Promise<ListenerOutcome> {
    return this.logged("listener join", () => this.runGuestJoin(channelId, participantId, "listener"));
  }

  /** A join into a show someone else runs. */
  private async runGuestJoin(channelId: string, participantId: string, role: "listener" | "cohost" | "guest"): Promise<ListenerOutcome> {
    const settings = await this.voiceSettings();
    const request = { participantId, role, ttlSeconds: settings.joinTtlSeconds };
    for (let attempt = 0; attempt < settings.saveAttempts; attempt += 1) {
      const stored = await this.liveShow(channelId, settings.sessionIdleSeconds);
      if (stored === null || stored.state.activeProviderId === null) return { status: "off" };
      // With switching off for this join, the listener goes where the DJ is.
      const waits = await this.options.router.leavesMoveToDj(stored.state);
      const result = await this.options.router.join(stored.state, request, waits ? false : undefined);
      if (result.kind === "paused") return { status: "paused" };
      // Only a change of provider or a new room is saved; an ordinary join writes nothing.
      const changed = JSON.stringify(result.state) !== JSON.stringify(stored.state);
      // The save keeps the show's old time, so only a DJ join keeps a show alive.
      if (changed && !(await this.options.store.save(result.state, stored.version, stored.updatedAtUtcMs))) {
        await this.closeUnsaved(result.state, stored.state);
        continue;
      }
      // A listener counts only a short start here; connected time is counted by `listenerHeartbeat`.
      await this.options.router.recordJoinUsage(result.descriptor, role === "listener" ? settings.listenerJoinMinutes * 60 : request.ttlSeconds);
      return { status: "joined", join: result.descriptor };
    }
    throw new VoiceBusyError();
  }

  /**
   * A listener's "still here" signal: counts `voice.listenerHeartbeatMinutes` on the show's
   * provider. Answers `off` when no show is live. How often a signal is accepted is limited by the
   * `voice.heartbeat` rate limit, so one visitor cannot count more time than has passed.
   */
  listenerHeartbeat(channelId: string): Promise<{ readonly status: "off" | "paused" } | { readonly status: "counted"; readonly providerId: string }> {
    // `providerId` is where the show is now.
    return this.logged("listener heartbeat", async () => {
      const settings = await this.voiceSettings();
      const stored = await this.liveShow(channelId, settings.sessionIdleSeconds);
      const providerId = stored?.state.activeProviderId ?? null;
      if (stored === null || providerId === null) return { status: "off" as const };
      await this.options.router.recordConnectedMinutes(providerId, settings.listenerHeartbeatMinutes);
      // Without this a listener learns of a move or a pause only when their join runs out.
      const { listenersPaused } = await this.options.router.plan(stored.state);
      return listenersPaused ? { status: "paused" as const } : { status: "counted" as const, providerId };
    });
  }

  /** `end`, asked by a person: refused (false) while someone else holds the studio, so only the DJ running the show ends its voice. */
  async endBy(channelId: string, participantId: string): Promise<boolean> {
    const lease = (await this.options.coordinator?.getLease(channelId)) ?? null;
    if (lease !== null && lease.holderId !== participantId) return false;
    await this.end(channelId);
    return true;
  }

  /** Ends the channel's show: closes its rooms and forgets it. Safe to call when there is none. */
  end(channelId: string): Promise<void> {
    return this.logged("end", () => this.runEnd(channelId));
  }

  private async runEnd(channelId: string): Promise<void> {
    const { saveAttempts } = await this.voiceSettings();
    for (let attempt = 0; attempt < saveAttempts; attempt += 1) {
      const stored = await this.options.store.load(channelId);
      if (stored === null) return;
      if (await this.retire(stored)) return;
    }
    // The show kept changing under the request: say so instead of reporting an end that did not happen.
    throw new VoiceBusyError();
  }
}
