import type {
  ParticipantRole,
  ParticipantToken,
  ParticipantTokenRequest,
  VoiceRoomConfig,
  VoiceTransport,
} from "../../contracts";

const DEFAULT_REALTIME_BASE_URL = "https://rtc.live.cloudflare.com/v1";
const DEFAULT_TIMEOUT_MS = 10_000;
const VALID_ROLES = new Set<ParticipantRole>(["host", "cohost", "guest", "listener"]);

/** Thrown when Cloudflare Realtime SFU configuration, requests, or responses fail validation. */
export class VoiceTransportError extends Error {
  readonly statusCode?: number;

  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = "VoiceTransportError";
    if (statusCode !== undefined) {
      this.statusCode = statusCode;
    }
  }
}

/** Configuration options for `RealtimeVoiceTransport`. */
export interface RealtimeVoiceTransportOptions {
  readonly appId: string;
  readonly apiToken: string;
  readonly baseUrl?: string;
  readonly timeoutMs?: number;
  readonly fetchFn?: typeof fetch;
  readonly nowFn?: () => number;
}

function validateNonEmpty(value: string, fieldName: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new VoiceTransportError(`${fieldName} must be a non-empty string`);
  }
  return trimmed;
}

function deriveRoomId(channelId: string, sessionId: string): string {
  return `${validateNonEmpty(channelId, "channelId")}:${validateNonEmpty(sessionId, "sessionId")}`;
}

function unwrapPayload(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new VoiceTransportError("Invalid JSON payload from Realtime SFU API");
  }
  const obj = raw as Record<string, unknown>;
  if ("success" in obj && obj.success === false) {
    throw new VoiceTransportError("Realtime SFU API returned success=false");
  }
  const nested = obj.result;
  if (typeof nested === "object" && nested !== null && !Array.isArray(nested)) {
    return nested as Record<string, unknown>;
  }
  return obj;
}

/**
 * Cloudflare Realtime SFU HTTP API implementation of `VoiceTransport` (ADR 0001, ADR 0003).
 *
 * Enforces fail-fast configuration checks, bounded `AbortController` request
 * timeouts, and strict fail-closed response parsing.
 */
export class RealtimeVoiceTransport implements VoiceTransport {
  private readonly appId: string;
  private readonly apiToken: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly nowFn: () => number;

  constructor(options: RealtimeVoiceTransportOptions) {
    this.appId = validateNonEmpty(options.appId, "appId");
    this.apiToken = validateNonEmpty(options.apiToken, "apiToken");
    const baseUrl = (options.baseUrl ?? DEFAULT_REALTIME_BASE_URL).replace(/\/+$/, "");
    const parsedUrl = new URL(baseUrl);
    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      throw new VoiceTransportError("RealtimeVoiceTransport baseUrl must use http or https");
    }
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new VoiceTransportError("timeoutMs must be a positive finite number");
    }
    this.baseUrl = baseUrl;
    this.timeoutMs = timeoutMs;
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  /** Ensures a live SFU room exists for `(config.channelId, config.sessionId)`. */
  async ensureRoom(config: VoiceRoomConfig): Promise<{ readonly roomId: string }> {
    const channelId = validateNonEmpty(config.channelId, "channelId");
    const sessionId = validateNonEmpty(config.sessionId, "sessionId");
    if (!Number.isInteger(config.maxPublishers) || config.maxPublishers < 1) {
      throw new VoiceTransportError("maxPublishers must be an integer >= 1");
    }
    const roomId = deriveRoomId(channelId, sessionId);
    const body = await this.requestJson(
      `${this.baseUrl}/apps/${encodeURIComponent(this.appId)}/rooms`,
      {
        method: "POST",
        body: JSON.stringify({
          roomId,
          channelId,
          sessionId,
          maxPublishers: config.maxPublishers,
        }),
      },
    );
    const resolvedRoomId = body.roomId ?? body.id;
    if (typeof resolvedRoomId !== "string" || resolvedRoomId.trim().length === 0) {
      throw new VoiceTransportError("Realtime SFU ensureRoom response missing valid roomId");
    }
    return { roomId: resolvedRoomId };
  }

  /** Mints a short-lived SFU participant token bound to role and TTL. */
  async mintParticipantToken(request: ParticipantTokenRequest): Promise<ParticipantToken> {
    const channelId = validateNonEmpty(request.channelId, "channelId");
    const sessionId = validateNonEmpty(request.sessionId, "sessionId");
    const participantId = validateNonEmpty(request.participantId, "participantId");
    if (!VALID_ROLES.has(request.role)) {
      throw new VoiceTransportError(`Unsupported participant role: ${String(request.role)}`);
    }
    if (!Number.isFinite(request.ttlSeconds) || request.ttlSeconds <= 0) {
      throw new VoiceTransportError("ttlSeconds must be a positive finite number");
    }

    const roomId = deriveRoomId(channelId, sessionId);
    const nowUtcMs = Math.trunc(this.nowFn());
    const ttlSeconds = Math.trunc(request.ttlSeconds);
    const body = await this.requestJson(
      `${this.baseUrl}/apps/${encodeURIComponent(this.appId)}/rooms/${encodeURIComponent(roomId)}/tokens`,
      {
        method: "POST",
        body: JSON.stringify({
          channelId,
          sessionId,
          participantId,
          role: request.role,
          ttlSeconds,
        }),
      },
    );
    const token = body.token;
    if (typeof token !== "string" || token.trim().length === 0) {
      throw new VoiceTransportError("Realtime SFU token response missing valid token");
    }
    const responseRoomId =
      typeof body.roomId === "string" && body.roomId.trim().length > 0 ? body.roomId : roomId;
    const expiresAtUtcMs =
      typeof body.expiresAtUtcMs === "number" && Number.isFinite(body.expiresAtUtcMs)
        ? Math.trunc(body.expiresAtUtcMs)
        : nowUtcMs + ttlSeconds * 1_000;

    return { token, roomId: responseRoomId, expiresAtUtcMs };
  }

  /** Closes the SFU room idempotently (`404` treated as already closed). */
  async closeRoom(channelId: string, sessionId: string): Promise<void> {
    const roomId = deriveRoomId(channelId, sessionId);
    await this.requestJson(
      `${this.baseUrl}/apps/${encodeURIComponent(this.appId)}/rooms/${encodeURIComponent(roomId)}`,
      { method: "DELETE" },
      true,
    );
  }

  private async requestJson(
    url: string,
    init: { method: "POST" | "DELETE"; body?: string },
    allowNotFound = false,
  ): Promise<Record<string, unknown>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchFn(url, {
        method: init.method,
        headers: {
          authorization: `Bearer ${this.apiToken}`,
          "content-type": "application/json",
        },
        body: init.body,
        signal: controller.signal,
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : "network error";
      throw new VoiceTransportError(`Realtime SFU request failed: ${reason}`);
    } finally {
      clearTimeout(timer);
    }

    if (allowNotFound && response.status === 404) {
      return {};
    }
    if (!response.ok) {
      throw new VoiceTransportError(
        `Realtime SFU API returned HTTP ${response.status}`,
        response.status,
      );
    }
    if (response.status === 204) {
      return {};
    }
    try {
      const parsed: unknown = await response.json();
      return unwrapPayload(parsed);
    } catch (err) {
      const reason = err instanceof Error ? err.message : "malformed JSON";
      throw new VoiceTransportError(`Realtime SFU API response invalid: ${reason}`);
    }
  }
}
