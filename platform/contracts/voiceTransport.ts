/**
 * Provider-neutral live voice contract (ADR 0003, decision 7).
 *
 * One interface for every voice provider (providers are listed in ADR 0003).
 * Roles and permissions are Euno policy and are only mapped to a
 * provider's own concepts inside an adapter. Adapters hold no state: the
 * caller keeps the `roomRef` of each room in the polled studio state.
 */

/** Euno role of a person in a live show. Policy lives in Euno, not in a provider. */
export type ParticipantRole = "host" | "cohost" | "guest" | "listener";

/** Stable lowercase id of a provider. Also used as the usage provider id. */
export type VoiceProviderId = string;

/** Neutral usage metric a provider is billed in (names match ADR 0003, decision 5). */
export type VoiceUsageMetric = "voice.minutes" | "voice.egress_bytes" | "voice.peak_participants";

/** What a provider can do, so the router and Admin can compare providers. */
export interface VoiceCapabilities {
  readonly audioOnly: boolean;
  /** Provider limit on people in one room, or `null` when unknown or unlimited. */
  readonly maxParticipants: number | null;
  /** The metric this provider's free allowance is measured in. */
  readonly usageMetric: VoiceUsageMetric;
  /** Further metrics the provider limits, counted and checked next to `usageMetric` (for example people at once). */
  readonly alsoMeasuredIn?: readonly VoiceUsageMetric[];
}

/** Tells a browser which client library to load and what to pass it. */
export interface JoinDescriptor {
  readonly providerId: VoiceProviderId;
  /** Which browser client to load (defined by the adapter). */
  readonly clientKind: string;
  /** Server URL the client connects to, or `null` when the token alone is enough. */
  readonly endpoint: string | null;
  readonly token: string;
  readonly expiresAtUtcMs: number;
  readonly roomRef: string;
  /** The provider's own id for this person, where removing them needs it. */
  readonly memberId?: string;
}

/** A person to remove from a room: Euno's id for them, and the provider's where the join gave one. */
export interface RoomMember {
  readonly participantId: string;
  readonly memberId: string | null;
}

export interface OpenRoomRequest {
  readonly channelId: string;
  readonly sessionId: string;
}

export interface JoinRequest {
  readonly roomRef: string;
  readonly participantId: string;
  readonly role: ParticipantRole;
  readonly ttlSeconds: number;
}

/** One provider. Safe to call concurrently; keeps no state between calls. */
export interface VoiceTransport {
  readonly providerId: VoiceProviderId;
  readonly capabilities: VoiceCapabilities;
  /** Creates a room for one live session and returns the provider's own reference to it. */
  openRoom(request: OpenRoomRequest): Promise<{ readonly roomRef: string }>;
  createJoin(request: JoinRequest): Promise<JoinDescriptor>;
  /** Ends a room. Safe to call twice. Never throws for a room that is already gone. */
  closeRoom(roomRef: string): Promise<void>;
  /**
   * How many people are in a room now, for providers whose free allowance is a cap on people at
   * once (`voice.peak_participants`). Optional: providers billed in minutes do not need it.
   */
  countParticipants?(roomRef: string): Promise<number>;
  /** Puts one person out of a room, for providers that can. Never throws for someone already gone. */
  removeParticipant?(roomRef: string, member: RoomMember): Promise<void>;
  /**
   * Stops or allows one person's sound at the provider, so it does not rest on their own page. A new connection made
   * with the same join can undo it, so whoever wants the mute kept asks again. Never throws for someone not in the room.
   */
  setMuted?(roomRef: string, member: RoomMember, muted: boolean): Promise<void>;
}

/** Why a voice call failed, with no provider detail (detail goes to logs only). */
export type VoiceFailureKind = "invalid_request" | "unavailable" | "rejected" | "bad_response";

/** One usage report for the shared usage model (the metric registry is owned elsewhere). */
export interface VoiceUsageEvent {
  readonly providerId: VoiceProviderId;
  readonly metric: VoiceUsageMetric;
  readonly amount: number;
  readonly atUtcMs: number;
}

/** Receives voice usage. The app wires this to the shared `recordUsage`. */
export interface VoiceUsageSink {
  record(event: VoiceUsageEvent): void | Promise<void>;
}

/** How full a provider's admin-set limit is. Supplied by the shared limits evaluator. */
export type VoiceBudgetState = "ok" | "prepare" | "switch" | "exhausted";

/** Read-only view of remaining budget per provider. The limits evaluator implements this. */
export interface VoiceBudgetView {
  state(providerId: VoiceProviderId): Promise<VoiceBudgetState>;
}
