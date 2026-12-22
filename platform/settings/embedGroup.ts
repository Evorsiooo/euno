import { THEME_CHOICES } from "../../core";
import { defineGroup, int } from "./fields";
import { choice } from "./fieldsMore";

/**
 * The player another website puts in an iframe (ux-spec 3.5). Public, because the frame reads it before anyone signs in.
 * `pollIntervalSeconds` is how often the frame asks the now-playing route what is on (UNVALIDATED starting value; the
 * answer is cached for the `server` cache time, so asking faster than that gets the same answer). While nothing is on air
 * each answer doubles the wait, up to `offAirPollMaxSeconds`. `theme` is the frame's
 * light, dark or system theme.
 */
export const EMBED_GROUP = defineGroup("embed", "public", {
  pollIntervalSeconds: int(15, 5, 300),
  offAirPollMaxSeconds: int(600, 15, 3_600),
  theme: choice("system", THEME_CHOICES),
});
