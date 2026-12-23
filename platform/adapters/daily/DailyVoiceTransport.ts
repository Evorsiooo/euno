import { sha256Hex } from "../../contracts";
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
import {
  callProvider,
  nonEmpty,
  stringField,
  type ProviderTuningSource,
} from "../voice/providerHttp";

const API_BASE = "https://api.daily.co/v1";
/** Daily limits `user_id` to 36 characters. */
const MAX_USER_ID_LENGTH = 36;

export interface DailyVoiceTransportOptions {
  /** Daily API key (a bearer token). */
  readonly apiKey: string;
  /** Admin tuning, read on every call. Without it the seed defaults apply. */
  readonly tuning?: ProviderTuningSource;
  readonly fetchFn?: typeof fetch;
  readonly nowFn?: () => number;
}

/** Daily's `user_id` is at most 36 characters; a longer id becomes a hash of itself so two people never share one. */
async function userIdOf(participantId: string): Promise<string> {
  return participantId.length <= MAX_USER_ID_LENGTH ? participantId : (await sha256Hex(participantId)).slice(0, MAX_USER_ID_LENGTH);
}

/** The room name is the last path segment of the room URL, which is what the token must name. */
function roomNameOf(roomRef: string): { readonly name: string; readonly url: URL } {
  let url: URL;
  try {
    url = new URL(roomRef);
  } catch {
    throw new VoiceTransportError("invalid_request", "roomRef is not a URL");
  }
  const name = url.pathname.replace(/^\/+|\/+$/g, "");
  if (url.protocol !== "https:" || !url.hostname.endsWith(".daily.co") || !/^[A-Za-z0-9_-]+$/.test(name)) {
    throw new VoiceTransportError("invalid_request", "roomRef is not a Daily room URL");
  }
  return { name, url };
}

/**
 * Daily adapter. A room is a private Daily room; a join is a meeting token. The room reference is
 * the room's own URL (Daily returns it when the room is created), so no domain setting is needed.
 * Request shapes follow Daily's REST reference (create room, create meeting token, delete room,
 * https://docs.daily.co/reference/rest-api). Billing is in participant-minutes (`voice.minutes`).
 */
export class DailyVoiceTransport implements VoiceTransport {
  readonly providerId = "daily";
  readonly capabilities: VoiceCapabilities = {
    audioOnly: true,
    maxParticipants: null,
    usageMetric: "voice.minutes",
    alsoMeasuredIn: ["voice.egress_bytes"],
  };

  private readonly authHeaders: Readonly<Record<string, string>>;
  private readonly tuning: ProviderTuningSource;
  private readonly fetchFn: typeof fetch;
  private readonly nowFn: () => number;

  constructor(options: DailyVoiceTransportOptions) {
    this.authHeaders = { authorization: `Bearer ${nonEmpty(options.apiKey, "apiKey")}` };
    this.tuning = options.tuning ?? (() => Promise.resolve({ ...VOICE_GROUP.defaults }));
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  async openRoom(request: OpenRoomRequest): Promise<{ readonly roomRef: string }> {
    // Both ids are checked even though Daily names the room itself: an empty one is a caller bug.
    nonEmpty(request.channelId, "channelId");
    nonEmpty(request.sessionId, "sessionId");
    const tuning = await this.tuning();
    const data = await callProvider({
      url: `${API_BASE}/rooms`,
      method: "POST",
      headers: this.authHeaders,
      // No name: Daily picks an unguessable one. The room ends on its own at `exp`, so a forgotten room is not left behind.
      body: {
        privacy: "private",
        properties: { exp: Math.trunc(this.nowFn() / 1000) + tuning.maxTokenLifeSeconds, start_video_off: true },
      },
      tuning,
      fetchFn: this.fetchFn,
    });
    const url = stringField(data, "url");
    if (url === null) {
      throw new VoiceTransportError("bad_response", "create room: url missing");
    }
    return { roomRef: roomNameOf(url).url.href.replace(/\/+$/, "") };
  }

  async createJoin(request: JoinRequest): Promise<JoinDescriptor> {
    const { name, url } = roomNameOf(nonEmpty(request.roomRef, "roomRef"));
    const participantId = nonEmpty(request.participantId, "participantId");
    const tuning = await this.tuning();
    if (!Number.isFinite(request.ttlSeconds) || request.ttlSeconds <= 0 || request.ttlSeconds > tuning.maxTokenLifeSeconds) {
      throw new VoiceTransportError("invalid_request", "ttlSeconds out of range");
    }
    const expiresAtUtcMs = Math.trunc(this.nowFn()) + Math.trunc(request.ttlSeconds) * 1000;
    const isDj = request.role === "host" || request.role === "cohost";
    const data = await callProvider({
      url: `${API_BASE}/meeting-tokens`,
      method: "POST",
      headers: this.authHeaders,
      body: {
        properties: {
          room_name: name,
          user_id: await userIdOf(participantId),
          is_owner: isDj,
          exp: Math.trunc(expiresAtUtcMs / 1000),
          start_video_off: true,
          start_audio_off: request.role === "listener",
          // A listener can hear but not send. Everyone else may send audio only.
          permissions: { canSend: request.role === "listener" ? false : ["audio"] },
          // Listeners leave when their join ends, so the counted minutes are a real upper bound. The DJ is never ejected.
          eject_at_token_exp: !isDj,
        },
      },
      tuning,
      fetchFn: this.fetchFn,
    });
    const token = stringField(data, "token");
    if (token === null) {
      throw new VoiceTransportError("bad_response", "meeting token: token missing");
    }
    return {
      providerId: this.providerId,
      clientKind: "daily",
      endpoint: url.href.replace(/\/+$/, ""),
      token,
      expiresAtUtcMs,
      roomRef: request.roomRef,
    };
  }

  /** `eject` (https://docs.daily.co/reference/rest-api/rooms/eject, read 2026-12-23). `ban` stops them joining the room again. */
  async removeParticipant(roomRef: string, { participantId }: RoomMember): Promise<void> {
    const { name } = roomNameOf(nonEmpty(roomRef, "roomRef"));
    await callProvider({
      url: `${API_BASE}/rooms/${encodeURIComponent(name)}/eject`,
      method: "POST",
      headers: this.authHeaders,
      body: { user_ids: [await userIdOf(nonEmpty(participantId, "participantId"))], ban: true },
      tuning: await this.tuning(),
      fetchFn: this.fetchFn,
      okStatuses: [404],
    });
  }

  /**
   * `update-permissions` (https://docs.daily.co/reference/rest-api/rooms/session/update-permissions) takes participant
   * ids, found by user id in the room's presence list (https://docs.daily.co/reference/rest-api/rooms/get-room-presence),
   * both read 2026-12-23. That the presence `id` is that participant id is INFERRED. Daily's servers hold `canSend` in
   * SFU mode, which rooms use unless adaptive simulcast is switched off
   * (https://docs.daily.co/reference/rest-api/rooms/create-room).
   */
  async setMuted(roomRef: string, { participantId }: RoomMember, muted: boolean): Promise<void> {
    const { name } = roomNameOf(nonEmpty(roomRef, "roomRef"));
    const room = `${API_BASE}/rooms/${encodeURIComponent(name)}`;
    const userId = await userIdOf(nonEmpty(participantId, "participantId"));
    const tuning = await this.tuning();
    const shared = { headers: this.authHeaders, tuning, fetchFn: this.fetchFn };
    const presence = await callProvider({ ...shared, url: `${room}/presence`, method: "GET", okStatuses: [404] });
    const present: unknown[] = Array.isArray(presence.data) ? presence.data : [];
    const ids = present.flatMap((one) => {
      const found = one as { id?: unknown; userId?: unknown } | null;
      return found?.userId === userId && typeof found.id === "string" ? [found.id] : [];
    });
    if (ids.length === 0) return;
    const data = Object.fromEntries(ids.map((id) => [id, { canSend: muted ? false : ["audio"] }]));
    await callProvider({ ...shared, url: `${room}/update-permissions`, method: "POST", body: { data }, okStatuses: [404] });
  }

  async closeRoom(roomRef: string): Promise<void> {
    const { name } = roomNameOf(nonEmpty(roomRef, "roomRef"));
    // 404 means the room is already gone, which is the goal.
    await callProvider({
      url: `${API_BASE}/rooms/${encodeURIComponent(name)}`,
      method: "DELETE",
      headers: this.authHeaders,
      tuning: await this.tuning(),
      fetchFn: this.fetchFn,
      okStatuses: [404],
    });
  }
}
