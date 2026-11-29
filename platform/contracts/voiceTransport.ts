/**
 * Realtime WebRTC SFU voice transport contract (ADR 0001, ADR 0003).
 *
 * Abstracts Cloudflare Realtime SFU, LiveKit Cloud, or Daily so Live Studio
 * hosts, co-hosts, and optional call-in guests connect without vendor lock-in.
 */

export type ParticipantRole = "host" | "cohost" | "guest" | "listener";

export interface VoiceRoomConfig {
  readonly channelId: string;
  readonly sessionId: string;
  readonly maxPublishers: number;
}

export interface ParticipantTokenRequest {
  readonly channelId: string;
  readonly sessionId: string;
  readonly participantId: string;
  readonly role: ParticipantRole;
  readonly ttlSeconds: number;
}

export interface ParticipantToken {
  readonly token: string;
  readonly roomId: string;
  readonly expiresAtUtcMs: number;
}

export interface VoiceTransport {
  ensureRoom(config: VoiceRoomConfig): Promise<{ readonly roomId: string }>;
  mintParticipantToken(request: ParticipantTokenRequest): Promise<ParticipantToken>;
  closeRoom(channelId: string, sessionId: string): Promise<void>;
}
