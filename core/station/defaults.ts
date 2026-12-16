/**
 * Where a fresh station starts (seed values the admin replaces on the Station page). They live in `core/` so the
 * server's setting groups and the browser's fallback (when the public read has not answered yet) share one home.
 */
export const DEFAULT_STATION_NAME = "Your station";
export const DEFAULT_STATION_TAGLINE = "";
export const DEFAULT_STATION_TIME_ZONE = "UTC";
/** How long a browser request to this station may take before the screen gives up (the sign-in form, for one), in seconds. */
export const DEFAULT_CLIENT_REQUEST_TIMEOUT_SECONDS = 15;
