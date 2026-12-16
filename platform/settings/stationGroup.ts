import { DEFAULT_CLIENT_REQUEST_TIMEOUT_SECONDS, DEFAULT_STATION_NAME, DEFAULT_STATION_TAGLINE, DEFAULT_STATION_TIME_ZONE } from "../../core";
import { defineGroup, int, text, timeZone } from "./fields";

/**
 * The station's name, tagline and time zone (ux-spec 6.1). Public: the Public site, the shells and the sign-in screens show
 * them, and `requestTimeoutSeconds` is how long a browser request may take before its screen gives up, read before sign-in.
 * Everything here is replaceable; the logo comes with the Library step, which brings uploads.
 */
export const STATION_GROUP = defineGroup("station", "public", {
  name: text(DEFAULT_STATION_NAME, 1, 80),
  tagline: text(DEFAULT_STATION_TAGLINE, 0, 160),
  timeZone: timeZone(DEFAULT_STATION_TIME_ZONE),
  requestTimeoutSeconds: int(DEFAULT_CLIENT_REQUEST_TIMEOUT_SECONDS, 1, 120),
});
