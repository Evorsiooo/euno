import type {
  JoinDescriptor,
  ParticipantRole,
  RoomMember,
  VoiceBudgetState,
  VoiceBudgetView,
  VoiceProviderId,
  VoiceTransport,
  VoiceUsageMetric,
  VoiceUsageSink,
} from "../../contracts";
import { VOICE_GROUP } from "../../settings";
import { planVoice, type VoicePlan } from "./planVoice";
import { VoiceTransportError } from "./VoiceTransportError";

/** What the caller keeps in the polled studio state for one live show. */
export interface VoiceSessionState {
  readonly channelId: string;
  readonly sessionId: string;
  readonly activeProviderId: VoiceProviderId | null;
  readonly usedProviderIds: readonly VoiceProviderId[];
  /** Provider id to that provider's room reference. */
  readonly rooms: Readonly<Record<VoiceProviderId, string>>;
  /** The studio lease epoch the show was started under. Another epoch means another show. */
  readonly leaseEpoch?: number;
}

/** The part of the `voice` settings the router uses. Read on every call, so a saved change applies at once. */
export interface VoiceRouterSettings {
  readonly autoSwitch: boolean;
  readonly pauseListenersWhenExhausted: boolean;
  /** Provider ids, best first. A transport not listed is tried after the listed ones. */
  readonly priority: readonly VoiceProviderId[];
  /** KB one person is sent in a minute, for `voice.egress_bytes`. Left out: the seed default. */
  readonly participantMinuteKb?: number;
}

export interface VoiceRouterOptions {
  /** Transports that are set up. Their order is the fallback when no `settings` are given. */
  readonly transports: readonly VoiceTransport[];
  /** Admin settings source. Without it: auto-switch on, pausing on, and the order of `transports`. */
  readonly settings?: () => Promise<VoiceRouterSettings>;
  readonly budget: VoiceBudgetView;
  readonly usage?: VoiceUsageSink;
  readonly nowFn?: () => number;
  /** Receives failure detail for server logs. Never shown to visitors. */
  readonly log?: (detail: string) => void;
}

export interface VoiceJoinRequest {
  readonly participantId: string;
  readonly role: ParticipantRole;
  readonly ttlSeconds: number;
}

export type VoiceJoinResult =
  | { readonly kind: "joined"; readonly descriptor: JoinDescriptor; readonly state: VoiceSessionState }
  | { readonly kind: "paused"; readonly state: VoiceSessionState };

const DJ_ROLES: ReadonlySet<ParticipantRole> = new Set(["host", "cohost"]);

/**
 * Picks a provider per show by priority and remaining budget, and issues joins.
 * State is passed in and returned by value. The caller must serialise calls for
 * one show (including listener joins, which do not hold the studio lease), or
 * two first joins could open two rooms. `plan` changes nothing by itself: a
 * switch is recorded when a join lands on the new provider, or by `commitSwitch`.
 * If the budget view fails, every provider is treated as `ok` (fail open), so a
 * broken limits store never cuts the DJ.
 */
export class VoiceRouter {
  private readonly byId = new Map<VoiceProviderId, VoiceTransport>();
  private readonly options: VoiceRouterOptions;

  constructor(options: VoiceRouterOptions) {
    if (options.transports.length === 0) {
      throw new VoiceTransportError("invalid_request", "no voice provider configured");
    }
    for (const transport of options.transports) {
      if (this.byId.has(transport.providerId)) {
        throw new VoiceTransportError("invalid_request", `duplicate provider ${transport.providerId}`);
      }
      this.byId.set(transport.providerId, transport);
    }
    this.options = options;
  }

  /** Reads the budget of every provider and returns the plan for this show. */
  async plan(state: VoiceSessionState, autoSwitch?: boolean): Promise<VoicePlan> {
    const settings = await this.settings();
    const priority = this.priorityOf(settings);
    const entries = await Promise.all(
      priority.map(async (id) => [id, await this.budgetOf(id)] as const),
    );
    return planVoice({
      priority,
      states: Object.fromEntries(entries),
      activeProviderId: state.activeProviderId,
      usedProviderIds: state.usedProviderIds,
      autoSwitch: autoSwitch ?? settings.autoSwitch,
      pauseListenersWhenExhausted: settings.pauseListenersWhenExhausted,
    });
  }

  /**
   * Whether a move that is due should be left to the DJ's join: the provider in use is only at its switch point. A
   * listener who moved the show first would sit in a room the DJ has not reached yet.
   */
  async leavesMoveToDj(state: VoiceSessionState): Promise<boolean> {
    if (state.activeProviderId === null || (await this.plan(state)).action !== "switch") return false;
    return (await this.budgetOf(state.activeProviderId)) !== "exhausted";
  }

  private async settings(): Promise<VoiceRouterSettings> {
    const fallback: VoiceRouterSettings = {
      autoSwitch: true,
      pauseListenersWhenExhausted: true,
      priority: this.options.transports.map((t) => t.providerId),
    };
    if (this.options.settings === undefined) {
      return fallback;
    }
    try {
      return await this.options.settings();
    } catch {
      this.options.log?.("voice settings read failed; using the starting order");
      return fallback;
    }
  }

  /** Listed providers first, in the admin's order; set-up providers that are not listed follow. */
  private priorityOf(settings: VoiceRouterSettings): VoiceProviderId[] {
    const configured = this.options.transports.map((t) => t.providerId);
    const listed = settings.priority.filter((id) => this.byId.has(id));
    return [...listed, ...configured.filter((id) => !listed.includes(id))];
  }

  /**
   * Issues a join on the planned provider. Hosts and co-hosts fall back to the
   * other providers if the first one fails, and are never paused; everyone
   * else gets `paused` when no provider has budget.
   */
  async join(state: VoiceSessionState, request: VoiceJoinRequest, autoSwitch?: boolean): Promise<VoiceJoinResult> {
    const plan = await this.plan(state, autoSwitch);
    const order = this.priorityOf(await this.settings());
    const isDj = DJ_ROLES.has(request.role);
    if (plan.activeProviderId === null || (plan.listenersPaused && !isDj)) {
      return { kind: "paused", state };
    }
    let lastError: unknown = null;
    for (const providerId of this.candidates(plan.activeProviderId, isDj, state.usedProviderIds, order)) {
      try {
        return await this.joinCommitted(state, providerId, request);
      } catch (err) {
        lastError = err;
        this.options.log?.(`join on ${providerId} failed: ${err instanceof VoiceTransportError ? err.detail : "error"}`);
      }
    }
    // Listeners and guests see "live voice paused" when no provider can serve them.
    if (!isDj) return { kind: "paused", state };
    throw lastError instanceof VoiceTransportError
      ? lastError
      : new VoiceTransportError("unavailable", "join failed");
  }

  /**
   * Planned provider first. Hosts and co-hosts may fall back to the others:
   * unused providers first, then ones already left, because the DJ is never cut
   * even if that means going back within a show.
   */
  private candidates(planned: VoiceProviderId, isDj: boolean, used: readonly VoiceProviderId[], order: readonly VoiceProviderId[]): VoiceProviderId[] {
    if (!isDj) return [planned];
    const rest = order.filter((id) => id !== planned);
    return [planned, ...rest.filter((id) => !used.includes(id)), ...rest.filter((id) => used.includes(id))];
  }

  /** Joins, and records a move to a provider that was not the active one. */
  private async joinCommitted(state: VoiceSessionState, providerId: VoiceProviderId, request: VoiceJoinRequest): Promise<VoiceJoinResult> {
    const result = await this.joinOn(state, providerId, request);
    return result.kind === "joined" && providerId !== state.activeProviderId
      ? { ...result, state: this.commitSwitch(result.state, providerId) }
      : result;
  }

  /** Makes `providerId` the active provider and records the one left as used. */
  commitSwitch(state: VoiceSessionState, providerId: VoiceProviderId): VoiceSessionState {
    const used = new Set([...state.usedProviderIds, providerId]);
    if (state.activeProviderId !== null) used.add(state.activeProviderId);
    return { ...state, activeProviderId: providerId, usedProviderIds: [...used] };
  }

  /** Issues a join on one named provider, for example the backup being pre-warmed. Does not change the active provider. */
  async joinOn(state: VoiceSessionState, providerId: VoiceProviderId, request: VoiceJoinRequest): Promise<VoiceJoinResult> {
    const transport = this.byId.get(providerId);
    if (transport === undefined) {
      throw new VoiceTransportError("invalid_request", `unknown provider ${providerId}`);
    }
    let roomRef = state.rooms[providerId];
    if (roomRef === undefined) {
      roomRef = (await transport.openRoom({ channelId: state.channelId, sessionId: state.sessionId })).roomRef;
    }
    const descriptor = await transport.createJoin({ roomRef, ...request });
    const first = state.activeProviderId === null;
    return {
      kind: "joined",
      descriptor,
      state: {
        ...state,
        activeProviderId: first ? providerId : state.activeProviderId,
        usedProviderIds: first ? [providerId] : state.usedProviderIds,
        rooms: { ...state.rooms, [providerId]: roomRef },
      },
    };
  }

  /** Forwards measured usage (for example participant-minutes) to the shared usage model. */
  async recordUsage(providerId: VoiceProviderId, amount: number, metric?: VoiceUsageMetric): Promise<void> {
    const transport = this.byId.get(providerId);
    if (transport === undefined || !Number.isFinite(amount) || amount < 0) {
      throw new VoiceTransportError("invalid_request", "usage report rejected");
    }
    const sink = this.options.usage;
    if (sink === undefined || amount === 0) return;
    await sink.record({
      providerId,
      metric: metric ?? transport.capabilities.usageMetric,
      amount,
      atUtcMs: Math.trunc((this.options.nowFn ?? Date.now)()),
    });
  }

  /**
   * Counts the use a just-issued join may cause, in the provider's own metric. Minutes: the join's
   * whole life (an upper bound, because a person may leave early). People at once: the people in the
   * room now, plus the one who is joining. Never throws: a failed count is logged and skipped, so
   * counting can never stop a join.
   */
  async recordJoinUsage(descriptor: JoinDescriptor, ttlSeconds: number): Promise<void> {
    const transport = this.byId.get(descriptor.providerId);
    if (transport === undefined) return;
    try {
      const { usageMetric, alsoMeasuredIn = [] } = transport.capabilities;
      const metrics = [usageMetric, ...alsoMeasuredIn];
      await this.recordMinutes(descriptor.providerId, Math.ceil(ttlSeconds / 60), metrics);
      if (metrics.includes("voice.peak_participants") && transport.countParticipants !== undefined) {
        await this.recordUsage(descriptor.providerId, (await transport.countParticipants(descriptor.roomRef)) + 1, "voice.peak_participants");
      }
    } catch (err) {
      this.options.log?.(`usage count failed for ${descriptor.providerId}: ${err instanceof VoiceTransportError ? err.detail : "error"}`);
    }
  }

  /**
   * Counts minutes a listener has spent connected, on one provider. Only the minutes metric is
   * counted; people-at-once providers get nothing here. Never throws: a failed count is logged.
   */
  async recordConnectedMinutes(providerId: VoiceProviderId, minutes: number): Promise<void> {
    const transport = this.byId.get(providerId);
    if (transport === undefined) return;
    try {
      const { usageMetric, alsoMeasuredIn = [] } = transport.capabilities;
      await this.recordMinutes(providerId, minutes, [usageMetric, ...alsoMeasuredIn]);
    } catch (err) {
      this.options.log?.(`usage count failed for ${providerId}: ${err instanceof VoiceTransportError ? err.detail : "error"}`);
    }
  }

  /** Counts participant-minutes, and the data they are estimated to use, in whichever of the two the provider has. */
  private async recordMinutes(providerId: VoiceProviderId, minutes: number, metrics: readonly VoiceUsageMetric[]): Promise<void> {
    if (metrics.includes("voice.minutes")) await this.recordUsage(providerId, minutes, "voice.minutes");
    if (metrics.includes("voice.egress_bytes")) {
      const kb = (await this.settings()).participantMinuteKb ?? VOICE_GROUP.defaults.participantMinuteKb;
      await this.recordUsage(providerId, minutes * kb * 1_000, "voice.egress_bytes");
    }
  }

  /** Ends every room of a show. A failure on one room is logged and does not stop the others. */
  async closeRooms(state: VoiceSessionState): Promise<void> {
    await Promise.all(
      Object.entries(state.rooms).map(async ([providerId, roomRef]) => {
        try {
          await this.byId.get(providerId)?.closeRoom(roomRef);
        } catch (err) {
          this.options.log?.(`closing room ${roomRef} on ${providerId} failed: ${err instanceof VoiceTransportError ? err.detail : "error"}`);
        }
      }),
    );
  }

  /** The providers that are set up on this host. */
  providerIds(): readonly VoiceProviderId[] {
    return [...this.byId.keys()];
  }

  /** Puts someone out of a room. A provider that fails or cannot is logged: their join still runs out by itself. */
  async remove(providerId: VoiceProviderId, roomRef: string, member: RoomMember): Promise<void> {
    try {
      await this.byId.get(providerId)?.removeParticipant?.(roomRef, member);
    } catch (err) {
      this.options.log?.(`removing someone on ${providerId} failed: ${err instanceof VoiceTransportError ? err.detail : "error"}`);
    }
  }

  /** Stops or allows someone's sound at the provider. A failure is logged, and the next ask tries again. */
  async setMuted(providerId: VoiceProviderId, roomRef: string, member: RoomMember, muted: boolean): Promise<void> {
    try {
      await this.byId.get(providerId)?.setMuted?.(roomRef, member, muted);
    } catch (err) {
      this.options.log?.(`muting someone on ${providerId} failed: ${err instanceof VoiceTransportError ? err.detail : "error"}`);
    }
  }

  private async budgetOf(providerId: VoiceProviderId): Promise<VoiceBudgetState> {
    try {
      return await this.options.budget.state(providerId);
    } catch {
      this.options.log?.(`budget read failed for ${providerId}`);
      return "ok";
    }
  }
}
