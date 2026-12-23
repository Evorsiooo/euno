import { DEFAULT_TAB_HANDOFF_FADE_MS } from "../../core";
import { defineGroup, flag, int } from "./fields";

/**
 * The browser player (public group, read by the player): the "Are you still listening?" prompt, which is off until
 * the station turns it on, and a few timings of the player's own. UNVALIDATED starting values; the bounds are only
 * safety limits against typos.
 * - `idlePromptAfterMs`: how long a listener may be quiet before the question.
 * - `autoPauseAfterPromptMs`: how long the player waits for an answer before it pauses the sound.
 * - `idleCheckIntervalMs`: how often the player checks that idle time.
 * - `deckPreRollMs`: how early the next track's player starts, silent, so its fade-in can be exact.
 * - `exactStartHeadMs`: how much of a track with no lead-in is decoded ahead so it starts exactly; `0` is off.
 * - `exactStartMaxKb`: the most of its file fetched for that.
 * - `exactStartToleranceMs`: how close the player's element must be to the decoded sound to take over early.
 * - `exactStartSwapMs`: the crossfade from the decoded sound to the element.
 * - `exactStartCheckMs`: how often the two are compared.
 * - `rateRampStepMs`: how often a tempo-matching speed ease-back is updated.
 * - `offAirRecheckMs`: while the station has nothing to play, how soon an open page looks again the first time.
 * - `offAirRecheckMaxMs`: each look that finds nothing doubles the wait, up to this.
 * - `homeRefreshMs`: how often an open Home asks what is playing (doubled like the above while off air).
 * - `replayPreloadMs`: how long before its time a replay fetches a file.
 * - `replayDriftMs`: how far a replay's sound may be from where it should be before it jumps there.
 */
export const PLAYER_GROUP = defineGroup("player", "public", {
  idlePromptEnabled: flag(false),
  idlePromptAfterMs: int(7_200_000, 60_000, 86_400_000),
  autoPauseAfterPromptMs: int(300_000, 10_000, 3_600_000),
  idleCheckIntervalMs: int(15_000, 1_000, 600_000),
  deckPreRollMs: int(400, 0, 10_000),
  exactStartHeadMs: int(5_000, 0, 30_000),
  exactStartMaxKb: int(256, 16, 8_192),
  exactStartToleranceMs: int(30, 1, 500),
  exactStartSwapMs: int(30, 5, 500),
  exactStartCheckMs: int(100, 20, 5_000),
  rateRampStepMs: int(50, 10, 5_000),
  offAirRecheckMs: int(30_000, 5_000, 600_000),
  offAirRecheckMaxMs: int(600_000, 5_000, 3_600_000),
  homeRefreshMs: int(30_000, 10_000, 600_000),
  replayPreloadMs: int(10_000, 1_000, 120_000),
  replayDriftMs: int(350, 50, 5_000),
});

/** Tab ownership: how playback moves between browser tabs of one station. */
export const TAB_OWNERSHIP_GROUP = defineGroup("tabOwnership", "public", {
  /** Fade (ms) when playback moves to another tab. `0` cuts at once. */
  handoffFadeMs: int(DEFAULT_TAB_HANDOFF_FADE_MS, 0, 10_000),
});
