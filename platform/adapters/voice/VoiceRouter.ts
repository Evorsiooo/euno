import type {
  JoinDescriptor,
  ParticipantRole,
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

/** Picks a provider per show by priority and remaining budget, and issues joins. */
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
      priority.map(async (id) => [id, await this.options.budget.state(id)] as const),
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
    const order = [plan.activeProviderId];
    if (isDj) {
      const rest = this.options.transports.map((t) => t.providerId).filter((id) => id !== plan.activeProviderId);
      order.push(...rest);
    }
    let lastError: unknown = null;
    for (const providerId of order) {
      try {
        return await this.joinOn(state, providerId, request);
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError instanceof VoiceTransportError
      ? lastError
      : new VoiceTransportError("unavailable", "join failed");
  }

  /** Issues a join on one named provider, for example the backup being pre-warmed. */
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
    const used = state.usedProviderIds.includes(providerId)
      ? state.usedProviderIds
      : [...state.usedProviderIds, providerId];
    return {
      kind: "joined",
      descriptor,
      state: {
        ...state,
        activeProviderId: state.activeProviderId ?? providerId,
        usedProviderIds: used,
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
}
