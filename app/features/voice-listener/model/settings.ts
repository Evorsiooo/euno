import {
  DEFAULT_LISTENER_VOICE_HEARTBEAT_MS,
  DEFAULT_LISTENER_VOICE_RECHECK_MS,
  DEFAULT_LISTENER_VOICE_RENEW_BEFORE_MS,
  DEFAULT_LISTENER_VOICE_RETRY_BASE_MS,
  DEFAULT_LISTENER_VOICE_RETRY_MAX_MS,
} from "../../../../core";
import { field } from "../../../entities/session/json";

export type ListenerVoiceSettings = {
  readonly heartbeatIntervalMs: number;
  readonly renewBeforeExpiryMs: number;
  readonly retryBaseMs: number;
  readonly retryMaxMs: number;
  readonly recheckMs: number;
};

/** Used until the public read answers, and for any value that does not read back as a number in range. The same seeds the server starts from. */
export const LISTENER_VOICE_FALLBACK: ListenerVoiceSettings = {
  heartbeatIntervalMs: DEFAULT_LISTENER_VOICE_HEARTBEAT_MS,
  renewBeforeExpiryMs: DEFAULT_LISTENER_VOICE_RENEW_BEFORE_MS,
  retryBaseMs: DEFAULT_LISTENER_VOICE_RETRY_BASE_MS,
  retryMaxMs: DEFAULT_LISTENER_VOICE_RETRY_MAX_MS,
  recheckMs: DEFAULT_LISTENER_VOICE_RECHECK_MS,
};

function num(value: unknown, min: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= min ? value : fallback;
}

/** Reads the `listenerVoice` part of the public settings answer. Exported for tests. */
export function listenerVoiceFromAnswer(body: unknown): ListenerVoiceSettings {
  const g = field(body, "settings", "listenerVoice");
  const base = LISTENER_VOICE_FALLBACK;
  const retryBaseMs = num(field(g, "retryBaseMs"), 1, base.retryBaseMs);
  return {
    heartbeatIntervalMs: num(field(g, "heartbeatIntervalMs"), 1_000, base.heartbeatIntervalMs),
    renewBeforeExpiryMs: num(field(g, "renewBeforeExpiryMs"), 0, base.renewBeforeExpiryMs),
    retryBaseMs,
    retryMaxMs: Math.max(retryBaseMs, num(field(g, "retryMaxMs"), 1, base.retryMaxMs)),
    recheckMs: num(field(g, "recheckMs"), 1_000, base.recheckMs),
  };
}
