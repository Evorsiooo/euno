import { clockText } from "./show";
import type { QueueTrack } from "./queueApi";

/**
 * Time left, and what the DJ can talk over: the intro still to go, or how far away the outro is. A skipped track ends
 * early, so an outro at or past its end is never reached and is not named.
 */
export function timing(track: QueueTrack, nowMs: number): string {
  const into = nowMs - track.startUtcMs;
  const left = `${clockText(track.durationMs - into)} left`;
  if (track.introEndsInMs !== null && into < track.introEndsInMs) return `${left}. Intro ends in ${clockText(track.introEndsInMs - into)}.`;
  if (track.outroStartsInMs === null || track.outroStartsInMs >= track.durationMs) return left;
  return into < track.outroStartsInMs ? `${left}. Outro in ${clockText(track.outroStartsInMs - into)}.` : `${left}. Outro.`;
}
