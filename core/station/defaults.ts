/**
 * Where a fresh station starts (seed values the admin replaces on the Station page). They live in `core/` so the
 * server's setting groups and the browser's fallback (when the public read has not answered yet) share one home.
 */
export const DEFAULT_STATION_NAME = "Your station";
export const DEFAULT_STATION_TAGLINE = "";
export const DEFAULT_STATION_TIME_ZONE = "UTC";
/** How long a browser request to this station may take before the screen gives up (the sign-in form, for one), in seconds. */
export const DEFAULT_CLIENT_REQUEST_TIMEOUT_SECONDS = 15;

/**
 * How the listener's voice connection behaves (seed values for the `listenerVoice` settings; the admin replaces them).
 * UNVALIDATED starting values: nothing has run against a real provider yet.
 */
/** How often a connected listener sends the "still here" signal, in ms. The server counts `voice.listenerHeartbeatMinutes` (seed 1) for each accepted signal, so the two settings should be changed together. */
export const DEFAULT_LISTENER_VOICE_HEARTBEAT_MS = 60_000;
/** How long before a join runs out the browser asks for a new one, in ms. */
export const DEFAULT_LISTENER_VOICE_RENEW_BEFORE_MS = 60_000;
/** First wait after a failed ask or connection, in ms. Each further failure doubles it up to the longest wait. */
export const DEFAULT_LISTENER_VOICE_RETRY_BASE_MS = 3_000;
export const DEFAULT_LISTENER_VOICE_RETRY_MAX_MS = 60_000;
/** How long to wait before asking again when there is no live voice or it is paused, in ms. */
export const DEFAULT_LISTENER_VOICE_RECHECK_MS = 60_000;
/** How much a wait is randomly shortened (0.5: a wait lands between half and all of its length), so listeners do not return together. */
export const DEFAULT_LISTENER_VOICE_RETRY_JITTER = 0.5;
/** On a provider switch, how long the old room fades out while the new one fades in, in ms. 0 switches at once. */
export const DEFAULT_LISTENER_VOICE_SWITCH_FADE_MS = 800;
/** The safe range of each listener-voice setting. The server checks against it and the browser clamps to it. */
export const LISTENER_VOICE_BOUNDS = {
  heartbeatIntervalMs: { min: 10_000, max: 600_000 },
  renewBeforeExpiryMs: { min: 0, max: 3_600_000 },
  retryBaseMs: { min: 100, max: 600_000 },
  retryMaxMs: { min: 100, max: 3_600_000 },
  recheckMs: { min: 5_000, max: 3_600_000 },
  retryJitterRatio: { min: 0, max: 1 },
  switchFadeMs: { min: 0, max: 5_000 },
} as const;
