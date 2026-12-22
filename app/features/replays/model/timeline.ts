/** What a replay sounds like at one moment: which files play, and how far into each. */
import type { ReplayShow, ReplayTrack } from "./replayData";

export type Sound = { readonly key: string; readonly url: string; readonly kind: "music" | "voice"; readonly offsetMs: number };

/** How long before its time a file is fetched, so it starts on time. */
export const PRELOAD_MS = 10_000;

type Placed = { readonly atMs: number; readonly durationMs: number; readonly url: string | null };

function near(list: readonly Placed[], kind: Sound["kind"], positionMs: number): readonly Sound[] {
  return list.flatMap((item, index) => {
    const offsetMs = positionMs - item.atMs;
    if (item.url === null || offsetMs < -PRELOAD_MS || offsetMs >= item.durationMs) return [];
    return [{ key: `${kind}-${index}`, url: item.url, kind, offsetMs }];
  });
}

/** The files to hold at `positionMs`: those playing (offset 0 or more) and those about to (offset below 0). */
export function soundsAt(show: ReplayShow, positionMs: number): readonly Sound[] {
  return [...near(show.tracks, "music", positionMs), ...near(show.voice, "voice", positionMs)];
}

/** The song heard at `positionMs` (the newest one when two overlap), jingles aside. */
export function trackAt(show: ReplayShow, positionMs: number): ReplayTrack | null {
  let found: ReplayTrack | null = null;
  for (const track of show.tracks) {
    if (!track.isJingle && track.atMs <= positionMs && positionMs < track.atMs + track.durationMs && (found === null || track.atMs >= found.atMs)) found = track;
  }
  return found;
}
