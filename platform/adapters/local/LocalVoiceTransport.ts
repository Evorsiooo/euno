import type {
  ParticipantRole,
  ParticipantToken,
  ParticipantTokenRequest,
  VoiceRoomConfig,
  VoiceTransport,
} from "../../contracts";

interface LocalVoiceRoom {
  readonly roomId: string;
  readonly channelId: string;
  readonly sessionId: string;
  readonly maxPublishers: number;
}

const VALID_ROLES = new Set<ParticipantRole>(["host", "cohost", "guest", "listener"]);

/** Configuration options for `LocalVoiceTransport`. */
export interface LocalVoiceTransportOptions {
  /** Optional clock source in UTC milliseconds for deterministic testing. */
  readonly nowFn?: () => number;
}

function buildRoomId(channelId: string, sessionId: string): string {
  const c = channelId.trim();
  const s = sessionId.trim();
  if (c.length === 0 || s.length === 0) {
    throw new Error("channelId and sessionId must be non-empty strings");
  }
  return `${c}:${s}`;
}

/**
 * Deterministic in-memory `VoiceTransport` adapter for local tests and
 * vendor-free studio harness verification (ADR 0001, ADR 0003).
 *
 * Requires `ensureRoom` before `mintParticipantToken` and rejects token minting
 * once a room has been closed via `closeRoom`.
 */
export class LocalVoiceTransport implements VoiceTransport {
  private readonly rooms = new Map<string, LocalVoiceRoom>();
  private readonly nowFn: () => number;
  private tokenSeq = 1;

  constructor(options: LocalVoiceTransportOptions = {}) {
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  /** Creates or returns an active room keyed by `(config.channelId, config.sessionId)`. */
  async ensureRoom(config: VoiceRoomConfig): Promise<{ readonly roomId: string }> {
    if (!Number.isInteger(config.maxPublishers) || config.maxPublishers < 1) {
      throw new RangeError("VoiceRoomConfig.maxPublishers must be an integer >= 1");
    }
    const roomId = buildRoomId(config.channelId, config.sessionId);
    if (!this.rooms.has(roomId)) {
      this.rooms.set(roomId, {
        roomId,
        channelId: config.channelId.trim(),
        sessionId: config.sessionId.trim(),
        maxPublishers: config.maxPublishers,
      });
    }
    return { roomId };
  }

  /** Mints a deterministic participant token for an open voice room. */
  async mintParticipantToken(request: ParticipantTokenRequest): Promise<ParticipantToken> {
    const roomId = buildRoomId(request.channelId, request.sessionId);
    if (!this.rooms.has(roomId)) {
      throw new Error(`Voice room "${roomId}" does not exist or has been closed`);
    }
    if (request.participantId.trim().length === 0) {
      throw new Error("ParticipantTokenRequest.participantId must be a non-empty string");
    }
    if (!VALID_ROLES.has(request.role)) {
      throw new Error(`Unsupported participant role: ${String(request.role)}`);
    }
    if (!Number.isFinite(request.ttlSeconds) || request.ttlSeconds <= 0) {
      throw new RangeError("ParticipantTokenRequest.ttlSeconds must be a positive finite number");
    }

    const expiresAtUtcMs =
      Math.trunc(this.nowFn()) + Math.trunc(request.ttlSeconds * 1_000);
    const seq = this.tokenSeq++;
    const token = `local-voice.${roomId}.${request.participantId.trim()}.${request.role}.${seq}`;
    return { token, roomId, expiresAtUtcMs };
  }

  /** Closes the voice room idempotently. */
  async closeRoom(channelId: string, sessionId: string): Promise<void> {
    const roomId = buildRoomId(channelId, sessionId);
    this.rooms.delete(roomId);
  }
}
