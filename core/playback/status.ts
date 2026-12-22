/**
 * Listener-facing status derived from the machine state. It carries no
 * internals: the UI maps each value to plain, generic wording.
 */
import { type MonoMs } from "../clock/time";
import { isActive, serverNowOf } from "./run";
import { type PlaybackState, type PlaybackStatus } from "./types";

/** What the listener should be shown right now. */
export function derivePlaybackStatus(state: PlaybackState, now: MonoMs): PlaybackStatus {
  if (state.source === "live") {
    return "live";
  }
  // A pause the listener chose stays theirs, even if the idle guard fired too.
  if (!state.intent.wantsPlay) {
    return "idle";
  }
  if (state.intent.afkPaused) {
    return "paused_idle";
  }
  if (state.audio !== "ready") {
    return "unlocking";
  }
  const { transport } = state;
  if (transport.kind === "failed") {
    return "failed";
  }
  if (transport.kind === "recovering") {
    return "recovering";
  }
  if (transport.kind === "playing") {
    return "playing";
  }
  if (transport.kind === "fading") {
    const serverNow = serverNowOf(state, now);
    return serverNow !== null && serverNow >= transport.startsAtUtcMs ? "crossfading" : "playing";
  }
  return isActive(state) ? "buffering" : "idle";
}
