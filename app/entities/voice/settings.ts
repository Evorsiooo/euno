import {
  DEFAULT_LISTENER_VOICE_HEARTBEAT_MS,
  DEFAULT_LISTENER_VOICE_RECHECK_MS,
  DEFAULT_LISTENER_VOICE_RENEW_BEFORE_MS,
  DEFAULT_LISTENER_VOICE_RETRY_BASE_MS,
  DEFAULT_LISTENER_VOICE_RETRY_JITTER,
  DEFAULT_LISTENER_VOICE_RETRY_MAX_MS,
  DEFAULT_LISTENER_VOICE_SWITCH_FADE_MS,
  LISTENER_VOICE_BOUNDS as B,
} from "../../../core";
import { field } from "../session/json";

export type ListenerVoiceSettings = {
  readonly heartbeatIntervalMs: number;
  readonly renewBeforeExpiryMs: number;
  readonly retryBaseMs: number;
  readonly retryMaxMs: number;
  readonly recheckMs: number;
  readonly retryJitterRatio: number;
  readonly switchFadeMs: number;
};

/** Used until the public read answers, and for any value that is missing or outside the server's range. The same seeds the server starts from. */
export const LISTENER_VOICE_FALLBACK: ListenerVoiceSettings = {
  heartbeatIntervalMs: DEFAULT_LISTENER_VOICE_HEARTBEAT_MS,
  renewBeforeExpiryMs: DEFAULT_LISTENER_VOICE_RENEW_BEFORE_MS,
  retryBaseMs: DEFAULT_LISTENER_VOICE_RETRY_BASE_MS,
  retryMaxMs: DEFAULT_LISTENER_VOICE_RETRY_MAX_MS,
  recheckMs: DEFAULT_LISTENER_VOICE_RECHECK_MS,
  retryJitterRatio: DEFAULT_LISTENER_VOICE_RETRY_JITTER,
  switchFadeMs: DEFAULT_LISTENER_VOICE_SWITCH_FADE_MS,
};

function inRange(value: unknown, range: { readonly min: number; readonly max: number }, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= range.min && value <= range.max ? value : fallback;
}

/** Reads the `listenerVoice` part of the public settings answer. Exported for tests. */
export function listenerVoiceFromAnswer(body: unknown): ListenerVoiceSettings {
  const g = field(body, "settings", "listenerVoice");
  const base = LISTENER_VOICE_FALLBACK;
  const retryBaseMs = inRange(field(g, "retryBaseMs"), B.retryBaseMs, base.retryBaseMs);
  return {
    heartbeatIntervalMs: inRange(field(g, "heartbeatIntervalMs"), B.heartbeatIntervalMs, base.heartbeatIntervalMs),
    renewBeforeExpiryMs: inRange(field(g, "renewBeforeExpiryMs"), B.renewBeforeExpiryMs, base.renewBeforeExpiryMs),
    retryBaseMs,
    retryMaxMs: Math.max(retryBaseMs, inRange(field(g, "retryMaxMs"), B.retryMaxMs, base.retryMaxMs)),
    recheckMs: inRange(field(g, "recheckMs"), B.recheckMs, base.recheckMs),
    retryJitterRatio: inRange(field(g, "retryJitterRatio"), B.retryJitterRatio, base.retryJitterRatio),
    switchFadeMs: inRange(field(g, "switchFadeMs"), B.switchFadeMs, base.switchFadeMs),
  };
}
