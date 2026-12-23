import {
  DEFAULT_LISTENER_VOICE_HEARTBEAT_MS,
  DEFAULT_LISTENER_VOICE_RECHECK_MS,
  DEFAULT_LISTENER_VOICE_RENEW_BEFORE_MS,
  DEFAULT_LISTENER_VOICE_RETRY_BASE_MS,
  DEFAULT_LISTENER_VOICE_RETRY_JITTER,
  DEFAULT_LISTENER_VOICE_RETRY_MAX_MS,
  DEFAULT_LISTENER_VOICE_SWITCH_FADE_MS,
  LISTENER_VOICE_BOUNDS as B,
} from "../../core";
import { defineGroup, int, num } from "./fields";

/**
 * How the listener's browser keeps its live voice connection (Phase 4 step 3). Public: the browser reads it with the other
 * public settings. All times are in ms; the values are UNVALIDATED seeds the admin replaces.
 */
export const LISTENER_VOICE_GROUP = defineGroup(
  "listenerVoice",
  "public",
  {
    /** How often a connected listener sends the "still here" signal. Each accepted signal counts voice minutes on the server. */
    heartbeatIntervalMs: int(DEFAULT_LISTENER_VOICE_HEARTBEAT_MS, B.heartbeatIntervalMs.min, B.heartbeatIntervalMs.max),
    /** How long before a join runs out the browser asks for a new one. */
    renewBeforeExpiryMs: int(DEFAULT_LISTENER_VOICE_RENEW_BEFORE_MS, B.renewBeforeExpiryMs.min, B.renewBeforeExpiryMs.max),
    retryBaseMs: int(DEFAULT_LISTENER_VOICE_RETRY_BASE_MS, B.retryBaseMs.min, B.retryBaseMs.max),
    retryMaxMs: int(DEFAULT_LISTENER_VOICE_RETRY_MAX_MS, B.retryMaxMs.min, B.retryMaxMs.max),
    /** Wait before asking again when there is no live voice or it is paused. Also the shortest wait between two renewals. */
    recheckMs: int(DEFAULT_LISTENER_VOICE_RECHECK_MS, B.recheckMs.min, B.recheckMs.max),
    retryJitterRatio: num(DEFAULT_LISTENER_VOICE_RETRY_JITTER, B.retryJitterRatio.min, B.retryJitterRatio.max),
    /** How long the old room fades out while the new one fades in on a provider switch. 0 switches at once. */
    switchFadeMs: int(DEFAULT_LISTENER_VOICE_SWITCH_FADE_MS, B.switchFadeMs.min, B.switchFadeMs.max),
  },
  (v) => v.retryBaseMs <= v.retryMaxMs,
);
