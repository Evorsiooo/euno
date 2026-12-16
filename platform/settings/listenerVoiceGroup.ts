import {
  DEFAULT_LISTENER_VOICE_HEARTBEAT_MS,
  DEFAULT_LISTENER_VOICE_RECHECK_MS,
  DEFAULT_LISTENER_VOICE_RENEW_BEFORE_MS,
  DEFAULT_LISTENER_VOICE_RETRY_BASE_MS,
  DEFAULT_LISTENER_VOICE_RETRY_MAX_MS,
} from "../../core";
import { defineGroup, int } from "./fields";

/**
 * How the listener's browser keeps its live voice connection (Phase 4 step 3). Public: the browser reads it with the other
 * public settings. All times are in ms; the values are UNVALIDATED seeds the admin replaces.
 */
export const LISTENER_VOICE_GROUP = defineGroup(
  "listenerVoice",
  "public",
  {
    /** How often a connected listener sends the "still here" signal. Each accepted signal counts voice minutes on the server. */
    heartbeatIntervalMs: int(DEFAULT_LISTENER_VOICE_HEARTBEAT_MS, 10_000, 600_000),
    /** How long before a join runs out the browser asks for a new one. */
    renewBeforeExpiryMs: int(DEFAULT_LISTENER_VOICE_RENEW_BEFORE_MS, 0, 3_600_000),
    retryBaseMs: int(DEFAULT_LISTENER_VOICE_RETRY_BASE_MS, 100, 600_000),
    retryMaxMs: int(DEFAULT_LISTENER_VOICE_RETRY_MAX_MS, 100, 3_600_000),
    /** Wait before asking again when there is no live voice or it is paused. */
    recheckMs: int(DEFAULT_LISTENER_VOICE_RECHECK_MS, 5_000, 3_600_000),
  },
  (v) => v.retryBaseMs <= v.retryMaxMs,
);
