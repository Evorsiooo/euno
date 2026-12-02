import type {
  JoinDescriptor,
  JoinRequest,
  OpenRoomRequest,
  ParticipantRole,
  VoiceCapabilities,
  VoiceTransport,
} from "../../contracts";
import { VoiceTransportError } from "../voice/VoiceTransportError";

const ROLES = new Set<ParticipantRole>(["host", "cohost", "guest", "listener"]);

export interface LocalVoiceTransportOptions {
  /** Provider id to report, so tests can run several fake providers. Default `local`. */
  readonly providerId?: string;
  readonly nowFn?: () => number;
}

/**
 * In-memory `VoiceTransport` for tests and the vendor-free studio harness
 * (ADR 0003). Its tokens are guessable: it must never serve a real show.
 */
export class LocalVoiceTransport implements VoiceTransport {
  readonly providerId: string;
  readonly capabilities: VoiceCapabilities = {
    audioOnly: true,
    maxParticipants: null,
    usageMetric: "voice.minutes",
  };

  private readonly rooms = new Set<string>();
  private readonly nowFn: () => number;
  private seq = 1;

  constructor(options: LocalVoiceTransportOptions = {}) {
    this.providerId = options.providerId ?? "local";
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  async openRoom(request: OpenRoomRequest): Promise<{ readonly roomRef: string }> {
    const channel = request.channelId.trim();
    const session = request.sessionId.trim();
    if (channel.length === 0 || session.length === 0) {
      throw new VoiceTransportError("invalid_request", "channelId and sessionId are required");
    }
    const roomRef = `${this.providerId}:${channel}:${session}`;
    this.rooms.add(roomRef);
    return { roomRef };
  }

  async createJoin(request: JoinRequest): Promise<JoinDescriptor> {
    if (!this.rooms.has(request.roomRef)) {
      throw new VoiceTransportError("rejected", "room is not open");
    }
    const participantId = request.participantId.trim();
    if (participantId.length === 0 || !ROLES.has(request.role)) {
      throw new VoiceTransportError("invalid_request", "participant or role invalid");
    }
    if (!Number.isFinite(request.ttlSeconds) || request.ttlSeconds <= 0) {
      throw new VoiceTransportError("invalid_request", "ttlSeconds must be positive");
    }
    const token = `local-voice.${request.roomRef}.${participantId}.${request.role}.${this.seq++}`;
    return {
      providerId: this.providerId,
      clientKind: "local-test",
      endpoint: null,
      token,
      expiresAtUtcMs: Math.trunc(this.nowFn()) + Math.trunc(request.ttlSeconds) * 1000,
      roomRef: request.roomRef,
    };
  }

  async closeRoom(roomRef: string): Promise<void> {
    this.rooms.delete(roomRef);
  }
}
