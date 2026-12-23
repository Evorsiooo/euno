import type {
  JoinDescriptor,
  JoinRequest,
  OpenRoomRequest,
  RoomMember,
  ParticipantRole,
  VoiceCapabilities,
  VoiceTransport,
} from "../../contracts";
import { VOICE_GROUP } from "../../settings";
import { VoiceTransportError } from "../voice/VoiceTransportError";

/** The part of the `voice` settings a provider adapter uses. Read on every call. */
export interface VoiceProviderTuning {
  readonly requestTimeoutMs: number;
  readonly maxTokenLifeSeconds: number;
  readonly unavailableFromStatus: number;
  readonly unavailableStatuses: readonly number[];
}

const API_BASE = "https://api.cloudflare.com/client/v4";
const ROLES: readonly ParticipantRole[] = ["host", "cohost", "guest", "listener"];

/**
 * Preset names created in the RealtimeKit app, one per Euno role. Each preset
 * must be an audio-only meeting type, which decides the audio-only rate
 * (https://developers.cloudflare.com/realtime/realtimekit/platform/pricing/).
 */
export type RealtimeKitPresets = Readonly<Record<ParticipantRole, string>>;

export interface RealtimeKitVoiceTransportOptions {
  readonly accountId: string;
  readonly appId: string;
  /** Cloudflare API token with the Realtime permission. */
  readonly apiToken: string;
  readonly presets: RealtimeKitPresets;
  /** Admin tuning, read on every call. Without it the seed defaults apply (with `timeoutMs` if given). */
  readonly tuning?: () => Promise<VoiceProviderTuning>;
  readonly timeoutMs?: number;
  readonly fetchFn?: typeof fetch;
  readonly nowFn?: () => number;
}

function nonEmpty(value: string, field: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new VoiceTransportError("invalid_request", `${field} is empty`);
  }
  return trimmed;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function str(obj: Record<string, unknown>, key: string): string | null {
  const v = obj[key];
  return typeof v === "string" && v.trim().length > 0 ? v : null;
}

/**
 * Cloudflare RealtimeKit adapter. A room is a RealtimeKit meeting; a join is a
 * participant whose `token` the browser SDK uses. Request and response shapes
 * follow the official API reference (create a meeting, add a participant,
 * https://developers.cloudflare.com/api/resources/realtime_kit/subresources/meetings/).
 */
export class RealtimeKitVoiceTransport implements VoiceTransport {
  readonly providerId = "cloudflare";
  readonly capabilities: VoiceCapabilities = {
    audioOnly: true,
    maxParticipants: null,
    usageMetric: "voice.minutes",
    alsoMeasuredIn: ["voice.egress_bytes"],
  };

  private readonly meetingsUrl: string;
  private readonly apiToken: string;
  private readonly presets: RealtimeKitPresets;
  private readonly tuning: () => Promise<VoiceProviderTuning>;
  private readonly fetchFn: typeof fetch;
  private readonly nowFn: () => number;

  constructor(options: RealtimeKitVoiceTransportOptions) {
    const account = encodeURIComponent(nonEmpty(options.accountId, "accountId"));
    const app = encodeURIComponent(nonEmpty(options.appId, "appId"));
    this.meetingsUrl = `${API_BASE}/accounts/${account}/realtime/kit/${app}/meetings`;
    this.apiToken = nonEmpty(options.apiToken, "apiToken");
    for (const role of ROLES) {
      nonEmpty(options.presets[role], `preset ${role}`);
    }
    this.presets = options.presets;
    const timeoutMs = options.timeoutMs ?? VOICE_GROUP.defaults.requestTimeoutMs;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new VoiceTransportError("invalid_request", "timeoutMs must be positive");
    }
    this.tuning = options.tuning ?? (() => Promise.resolve({ ...VOICE_GROUP.defaults, requestTimeoutMs: timeoutMs }));
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  async openRoom(request: OpenRoomRequest): Promise<{ readonly roomRef: string }> {
    const title = `${nonEmpty(request.channelId, "channelId")}:${nonEmpty(request.sessionId, "sessionId")}`;
    const data = await this.call(this.meetingsUrl, "POST", { title }, await this.tuning());
    const id = str(data, "id");
    if (id === null) {
      throw new VoiceTransportError("bad_response", "create meeting: data.id missing");
    }
    return { roomRef: id };
  }

  async createJoin(request: JoinRequest): Promise<JoinDescriptor> {
    const roomRef = nonEmpty(request.roomRef, "roomRef");
    const participantId = nonEmpty(request.participantId, "participantId");
    const preset = this.presets[request.role];
    if (preset === undefined) {
      throw new VoiceTransportError("invalid_request", `unknown role ${String(request.role)}`);
    }
    const tuning = await this.tuning();
    if (!Number.isFinite(request.ttlSeconds) || request.ttlSeconds <= 0 || request.ttlSeconds > tuning.maxTokenLifeSeconds) {
      throw new VoiceTransportError("invalid_request", "ttlSeconds out of range");
    }
    const expiresAtUtcMs = Math.trunc(this.nowFn()) + Math.trunc(request.ttlSeconds) * 1000;
    const data = await this.call(
      `${this.meetingsUrl}/${encodeURIComponent(roomRef)}/participants`,
      "POST",
      {
        custom_participant_id: participantId,
        preset_name: preset,
        token: { expires_on: new Date(expiresAtUtcMs).toISOString() },
      },
      tuning,
    );
    const token = str(data, "token");
    if (token === null) {
      throw new VoiceTransportError("bad_response", "add participant: data.token missing");
    }
    const memberId = str(data, "id");
    return {
      ...(memberId === null ? {} : { memberId }),
      providerId: this.providerId,
      clientKind: "cloudflare-realtimekit",
      endpoint: null,
      token,
      expiresAtUtcMs,
      roomRef,
    };
  }

  /**
   * Kicks one person from the running session
   * (https://developers.cloudflare.com/api/resources/realtime_kit/subresources/active-session/methods/kick_participants,
   * read 2026-12-23). Whether their token can bring them back is UNKNOWN.
   */
  async removeParticipant(roomRef: string, { memberId }: RoomMember): Promise<void> {
    if (memberId === null) return;
    const room = encodeURIComponent(nonEmpty(roomRef, "roomRef"));
    await this.call(`${this.meetingsUrl}/${room}/active-session/kick`, "POST", { participant_ids: [memberId] }, await this.tuning());
  }

  /**
   * `active-session/mute` (https://developers.cloudflare.com/api/realtime/kit/meetings/active/methods/mute/, read
   * 2026-12-23). The reference lists no call that stops them unmuting themselves, so it is asked again while the mute
   * lasts. Unmuting here does nothing: their page joins again and speaks.
   */
  async setMuted(roomRef: string, { memberId }: RoomMember, muted: boolean): Promise<void> {
    if (!muted || memberId === null) return;
    const room = encodeURIComponent(nonEmpty(roomRef, "roomRef"));
    await this.call(`${this.meetingsUrl}/${room}/active-session/mute`, "POST", { participant_ids: [memberId] }, await this.tuning());
  }

  /**
   * RealtimeKit ends a session shortly after the last participant leaves
   * (https://developers.cloudflare.com/realtime/realtimekit/concepts/), and the
   * API reference lists no call that ends a meeting, so there is nothing to do.
   */
  async closeRoom(roomRef: string): Promise<void> {
    nonEmpty(roomRef, "roomRef");
  }

  private async call(
    url: string,
    method: "POST",
    body: Record<string, unknown>,
    tuning: VoiceProviderTuning,
  ): Promise<Record<string, unknown>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), tuning.requestTimeoutMs);
    try {
      const response = await this.fetchFn(url, {
        method,
        headers: {
          authorization: `Bearer ${this.apiToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) {
        const unavailable =
          response.status >= tuning.unavailableFromStatus || tuning.unavailableStatuses.includes(response.status);
        const kind = unavailable ? "unavailable" : "rejected";
        throw new VoiceTransportError(kind, `HTTP ${response.status}`);
      }
      // The timer stays armed until the body is read, so a stalled body is bounded.
      const parsed = record(await response.json());
      const data = parsed === null ? null : record(parsed.data);
      if (parsed === null || parsed.success !== true || data === null) {
        throw new VoiceTransportError("bad_response", "envelope without success and data");
      }
      return data;
    } catch (err) {
      if (err instanceof VoiceTransportError) throw err;
      const reason = err instanceof Error ? err.name : "error";
      throw new VoiceTransportError("unavailable", `request failed: ${reason}`);
    } finally {
      clearTimeout(timer);
    }
  }
}
