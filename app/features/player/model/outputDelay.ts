import { AudioOutputClockAnchor, toServerTimeUtcMs, type ClockSyncSnapshot } from "../../../../core";
import type { AudioContextLike } from "./audioParts";

/** A timestamp this far from `performance.now()` is not about what is playing now. */
const MAX_TIMESTAMP_AGE_MS = 1_000;
/** The audio clock moves in small blocks, so a reading may land a little on the wrong side of zero. */
const JITTER_MS = 20;

/** The browser's timestamp, if it is one about what is playing now. */
function readStamp(context: AudioContextLike, monoNowMs: number): { readonly contextTime: number; readonly performanceTime: number } | null {
  const stamp = context.getOutputTimestamp?.();
  const contextTime = stamp?.contextTime;
  const performanceTime = stamp?.performanceTime;
  if (typeof contextTime !== "number" || typeof performanceTime !== "number" || !(contextTime > 0) || !(performanceTime > 0)) return null;
  return Math.abs(monoNowMs - performanceTime) <= MAX_TIMESTAMP_AGE_MS ? { contextTime, performanceTime } : null;
}

/**
 * How long after the audio clock handles a sound it is heard, in ms, from the browser's output timestamp
 * (https://webaudio.github.io/web-audio-api/#dom-audiocontext-getoutputtimestamp: `contextTime` is the frame the
 * output device is playing, at `performanceTime`; both are zero before the context has processed any audio).
 * `0` when `maxMs` is `0` (switched off). `null` when the browser gives nothing to go by: no such method, a context
 * that is not running, no server clock yet, or values that cannot be true. It never throws.
 */
export function outputDelayMs(context: AudioContextLike, monoNowMs: number, clock: ClockSyncSnapshot | null, maxMs: number): number | null {
  if (maxMs <= 0) return 0;
  if (context.state !== "running" || clock === null) return null;
  try {
    const stamp = readStamp(context, monoNowMs);
    if (stamp === null) return null;
    const anchor = new AudioOutputClockAnchor({ contextTimeSec: stamp.contextTime, clientMonoMs: stamp.performanceTime, clockSnapshot: clock });
    const delay = anchor.contextTimeSecToServerUtcMs(context.currentTime) - toServerTimeUtcMs(monoNowMs, clock);
    return delay >= -JITTER_MS && delay <= maxMs ? Math.max(0, delay) : null;
  } catch {
    return null;
  }
}
