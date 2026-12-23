import type {
  JoinDescriptor,
  JoinRequest,
  OpenRoomRequest,
  RoomMember,
  VoiceCapabilities,
  VoiceTransport,
} from "../../contracts";
import { VOICE_GROUP } from "../../settings";
import { VoiceTransportError } from "../voice/VoiceTransportError";
import { callProvider, nonEmpty, type ProviderTuningSource } from "../voice/providerHttp";

export interface LiveKitVoiceTransportOptions {
  /** LiveKit server URL, `wss://<project>.livekit.cloud` (an `https://` URL also works). */
  readonly url: string;
  readonly apiKey: string;
  readonly apiSecret: string;
  /** Admin tuning, read on every call. Without it the seed defaults apply. */
  readonly tuning?: ProviderTuningSource;
  readonly fetchFn?: typeof fetch;
  readonly nowFn?: () => number;
}

const encoder = new TextEncoder();

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function jsonPart(value: unknown): string {
  return base64Url(encoder.encode(JSON.stringify(value)));
}

/** Parses the configured URL into the websocket address clients use and the https address the server API uses. */
function parseServerUrl(raw: string): { readonly wsUrl: string; readonly httpUrl: string } {
  let parsed: URL;
  try {
    parsed = new URL(nonEmpty(raw, "url"));
  } catch (err) {
    if (err instanceof VoiceTransportError) throw err;
    throw new VoiceTransportError("invalid_request", "url is not a URL");
  }
  const secure = parsed.protocol === "wss:" || parsed.protocol === "https:";
  const plain = parsed.protocol === "ws:" || parsed.protocol === "http:";
  if (!secure && !plain) {
    throw new VoiceTransportError("invalid_request", "url must start with wss:// or https://");
  }
  const origin = `${parsed.host}`;
  return { wsUrl: `${secure ? "wss" : "ws"}://${origin}`, httpUrl: `${secure ? "https" : "http"}://${origin}` };
}

/**
 * LiveKit Cloud adapter. A join is an access token signed here with the API secret (a JWT, HS256),
 * so issuing one makes no network call. LiveKit creates a room when the first person joins it, so
 * `openRoom` only names the room. The server API (list people, delete a room) is used for the
 * concurrent-participant count and for ending a show. Claims follow
 * https://docs.livekit.io/frontends/authentication/tokens/ and the server API
 * https://docs.livekit.io/reference/server/server-apis/. The free plan limits participant-minutes
 * (`voice.minutes`) and people at once (`voice.peak_participants`); both are counted.
 */
export class LiveKitVoiceTransport implements VoiceTransport {
  readonly providerId = "livekit";
  readonly capabilities: VoiceCapabilities = {
    audioOnly: true,
    maxParticipants: null,
    usageMetric: "voice.minutes",
    alsoMeasuredIn: ["voice.peak_participants", "voice.egress_bytes"],
  };

  private readonly wsUrl: string;
  private readonly httpUrl: string;
  private readonly apiKey: string;
  private readonly keyPromise: Promise<CryptoKey>;
  private readonly tuning: ProviderTuningSource;
  private readonly fetchFn: typeof fetch;
  private readonly nowFn: () => number;

  constructor(options: LiveKitVoiceTransportOptions) {
    ({ wsUrl: this.wsUrl, httpUrl: this.httpUrl } = parseServerUrl(options.url));
    this.apiKey = nonEmpty(options.apiKey, "apiKey");
    const secret = nonEmpty(options.apiSecret, "apiSecret");
    // Imported once, lazily used; a rejected import surfaces on the first call as "unavailable".
    this.keyPromise = crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    this.keyPromise.catch(() => undefined);
    this.tuning = options.tuning ?? (() => Promise.resolve({ ...VOICE_GROUP.defaults }));
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  async openRoom(request: OpenRoomRequest): Promise<{ readonly roomRef: string }> {
    const channel = nonEmpty(request.channelId, "channelId");
    const session = nonEmpty(request.sessionId, "sessionId");
    return { roomRef: `${channel}:${session}` };
  }

  async createJoin(request: JoinRequest): Promise<JoinDescriptor> {
    const roomRef = nonEmpty(request.roomRef, "roomRef");
    const participantId = nonEmpty(request.participantId, "participantId");
    const tuning = await this.tuning();
    if (!Number.isFinite(request.ttlSeconds) || request.ttlSeconds <= 0 || request.ttlSeconds > tuning.maxTokenLifeSeconds) {
      throw new VoiceTransportError("invalid_request", "ttlSeconds out of range");
    }
    const expiresAtUtcMs = Math.trunc(this.nowFn()) + Math.trunc(request.ttlSeconds) * 1000;
    const canSpeak = request.role !== "listener";
    const token = await this.sign(
      {
        sub: participantId,
        exp: Math.trunc(expiresAtUtcMs / 1000),
        video: {
          room: roomRef,
          roomJoin: true,
          canPublish: canSpeak,
          canPublishData: false,
          canSubscribe: true,
          ...(canSpeak ? { canPublishSources: ["microphone"] } : {}),
        },
      },
    );
    return { providerId: this.providerId, clientKind: "livekit", endpoint: this.wsUrl, token, expiresAtUtcMs, roomRef };
  }

  async closeRoom(roomRef: string): Promise<void> {
    const room = nonEmpty(roomRef, "roomRef");
    // 404 means the room is already gone, which is the goal.
    await callProvider({
      url: `${this.httpUrl}/twirp/livekit.RoomService/DeleteRoom`,
      method: "POST",
      headers: { authorization: `Bearer ${await this.sign({ video: { roomCreate: true } })}` },
      body: { room },
      tuning: await this.tuning(),
      fetchFn: this.fetchFn,
      okStatuses: [404],
    });
  }

  /** `RemoveParticipant` (https://docs.livekit.io/reference/other/roomservice-api.md, read 2026-12-23). LiveKit Cloud also revokes the token. */
  async removeParticipant(roomRef: string, { participantId }: RoomMember): Promise<void> {
    const room = nonEmpty(roomRef, "roomRef");
    await callProvider({
      url: `${this.httpUrl}/twirp/livekit.RoomService/RemoveParticipant`,
      method: "POST",
      headers: { authorization: `Bearer ${await this.sign({ video: { roomAdmin: true, room } })}` },
      body: { room, identity: nonEmpty(participantId, "participantId") },
      tuning: await this.tuning(),
      fetchFn: this.fetchFn,
      okStatuses: [404],
    });
  }

  /**
   * `UpdateParticipant` (https://docs.livekit.io/reference/other/roomservice-api.md, read 2026-12-23). Without the right
   * to publish, their tracks are unpublished (https://docs.livekit.io/intro/basics/rooms-participants-tracks/participants.md).
   * The permission sent replaces the whole of theirs. LiveKit Cloud also revokes the token they joined with.
   */
  async setMuted(roomRef: string, { participantId }: RoomMember, muted: boolean): Promise<void> {
    const room = nonEmpty(roomRef, "roomRef");
    await callProvider({
      url: `${this.httpUrl}/twirp/livekit.RoomService/UpdateParticipant`,
      method: "POST",
      headers: { authorization: `Bearer ${await this.sign({ video: { roomAdmin: true, room } })}` },
      body: {
        room,
        identity: nonEmpty(participantId, "participantId"),
        permission: { canSubscribe: true, canPublish: !muted, canPublishData: false, canPublishSources: ["MICROPHONE"] },
      },
      tuning: await this.tuning(),
      fetchFn: this.fetchFn,
      okStatuses: [404],
    });
  }

  async countParticipants(roomRef: string): Promise<number> {
    const room = nonEmpty(roomRef, "roomRef");
    const data = await callProvider({
      url: `${this.httpUrl}/twirp/livekit.RoomService/ListParticipants`,
      method: "POST",
      headers: { authorization: `Bearer ${await this.sign({ video: { roomAdmin: true, room } })}` },
      body: { room },
      tuning: await this.tuning(),
      fetchFn: this.fetchFn,
    });
    // A room nobody has joined yet has no `participants` key in protobuf JSON, which means zero.
    const list = data.participants;
    if (list === undefined) return 0;
    if (!Array.isArray(list)) {
      throw new VoiceTransportError("bad_response", "list participants: participants is not a list");
    }
    return list.length;
  }

  /** Signs a short-lived token (admin calls) or a join token (when `exp` is given). */
  private async sign(claims: { readonly sub?: string; readonly exp?: number; readonly video: Record<string, unknown> }): Promise<string> {
    const nowSeconds = Math.trunc(this.nowFn() / 1000);
    const tuning = await this.tuning();
    const payload = {
      iss: this.apiKey,
      // Admin-call tokens live as long as one call may take, rounded up to whole seconds, plus a second.
      exp: claims.exp ?? nowSeconds + Math.ceil(tuning.requestTimeoutMs / 1000) + 1,
      ...(claims.sub === undefined ? {} : { sub: claims.sub }),
      video: claims.video,
    };
    const signingInput = `${jsonPart({ alg: "HS256", typ: "JWT" })}.${jsonPart(payload)}`;
    try {
      const signature = await crypto.subtle.sign("HMAC", await this.keyPromise, encoder.encode(signingInput));
      return `${signingInput}.${base64Url(new Uint8Array(signature))}`;
    } catch {
      throw new VoiceTransportError("unavailable", "token signing failed");
    }
  }
}
