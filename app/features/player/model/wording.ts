import { clockText } from "../../../shared/ui/time";
import type { PlaybackStatus } from "../../../../core";

/** What the listener reads for each state. Plain and generic: no reasons, no internals (ADR 0004, decision 6). */
export type StatusWords = {
  /** The short mode word beside the title. */
  readonly mode: string;
  /** A longer line for the Now playing view, or `null`. */
  readonly note: string | null;
};

export function statusWords(status: PlaybackStatus): StatusWords {
  switch (status) {
    case "playing":
    case "crossfading":
      return { mode: "Auto-DJ", note: null };
    case "live":
      return { mode: "Live", note: null };
    case "buffering":
      return { mode: "Connecting", note: null };
    case "unlocking":
      return { mode: "Ready", note: "Press Play to listen." };
    case "recovering":
      return { mode: "Reconnecting", note: "Reconnecting." };
    case "paused_idle":
      return { mode: "Paused", note: "Paused while you were away. Press Play to continue." };
    case "failed":
      return { mode: "Offline", note: "Offline. We will reconnect when you are back." };
    case "idle":
      return { mode: "Paused", note: null };
  }
}

/**
 * The mode word in the bar. A live DJ who pauses the music leaves nothing to load, but is still heard, so the bar says
 * "Live" and not "Connecting".
 */
export function barMode(status: PlaybackStatus, voice: VoiceState): string {
  return status === "buffering" && voice === "live" ? "Live" : statusWords(status).mode;
}

/** Whether the main button should offer Pause (sound is wanted and not paused by the idle guard). */
export function showsPause(status: PlaybackStatus, wantsPlay: boolean): boolean {
  return wantsPlay && status !== "paused_idle" && status !== "failed" && status !== "unlocking";
}

/** `m:ss`, or `h:mm:ss` from an hour up. Negative and broken values show as zero. */
export { clockText as formatClock };

/** The states of the live voice, as the voice client reports them. */
export type VoiceState = "off" | "paused" | "connecting" | "live" | "reconnecting";

/** The line about live voice, or `null` when there is nothing to say (music is never affected). */
export function voiceWords(state: VoiceState): string | null {
  if (state === "paused") return "Live voice paused. Music continues.";
  if (state === "reconnecting") return "Reconnecting voice";
  if (state === "live") return "Live voice";
  return null;
}
