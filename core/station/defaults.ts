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
/** How often a connected listener sends the "still here" signal, in ms. The server counts one minute for each accepted signal. */
export const DEFAULT_LISTENER_VOICE_HEARTBEAT_MS = 60_000;
/** How long before a join runs out the browser asks for a new one, in ms. */
export const DEFAULT_LISTENER_VOICE_RENEW_BEFORE_MS = 60_000;
/** First wait after a failed ask or connection, in ms. Each further failure doubles it up to the longest wait. */
export const DEFAULT_LISTENER_VOICE_RETRY_BASE_MS = 3_000;
export const DEFAULT_LISTENER_VOICE_RETRY_MAX_MS = 60_000;
/** How long to wait before asking again when there is no live voice or it is paused, in ms. */
export const DEFAULT_LISTENER_VOICE_RECHECK_MS = 60_000;
