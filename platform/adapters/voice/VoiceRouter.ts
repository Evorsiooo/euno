import type {
  JoinDescriptor,
  ParticipantRole,
  VoiceBudgetState,
  VoiceBudgetView,
  VoiceProviderId,
  VoiceTransport,
  VoiceUsageSink,
} from "../../contracts";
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
}

export interface VoiceRouterOptions {
  /** Transports in admin priority order, best first. */
  readonly transports: readonly VoiceTransport[];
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
  async plan(state: VoiceSessionState, autoSwitch: boolean): Promise<VoicePlan> {
    const priority = this.options.transports.map((t) => t.providerId);
    const entries = await Promise.all(
      priority.map(async (id) => [id, await this.budgetOf(id)] as const),
    );
    return planVoice({
      priority,
      states: Object.fromEntries(entries),
      activeProviderId: state.activeProviderId,
      usedProviderIds: state.usedProviderIds,
      autoSwitch,
    });
  }

  /**
   * Issues a join on the planned provider. Hosts and co-hosts fall back to the
   * other providers if the first one fails, and are never paused; everyone
   * else gets `paused` when no provider has budget.
   */
  async join(state: VoiceSessionState, request: VoiceJoinRequest, autoSwitch: boolean): Promise<VoiceJoinResult> {
    const plan = await this.plan(state, autoSwitch);
    const isDj = DJ_ROLES.has(request.role);
    if (plan.activeProviderId === null || (plan.listenersPaused && !isDj)) {
      return { kind: "paused", state };
    }
    let lastError: unknown = null;
    for (const providerId of this.candidates(plan.activeProviderId, isDj, state.usedProviderIds)) {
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
  private candidates(planned: VoiceProviderId, isDj: boolean, used: readonly VoiceProviderId[]): VoiceProviderId[] {
    if (!isDj) return [planned];
    const rest = this.options.transports.map((t) => t.providerId).filter((id) => id !== planned);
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
  async recordUsage(providerId: VoiceProviderId, amount: number): Promise<void> {
    const transport = this.byId.get(providerId);
    if (transport === undefined || !Number.isFinite(amount) || amount < 0) {
      throw new VoiceTransportError("invalid_request", "usage report rejected");
    }
    const sink = this.options.usage;
    if (sink === undefined || amount === 0) return;
    await sink.record({
      providerId,
      metric: transport.capabilities.usageMetric,
      amount,
      atUtcMs: Math.trunc((this.options.nowFn ?? Date.now)()),
    });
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
