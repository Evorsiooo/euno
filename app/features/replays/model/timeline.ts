/** What a replay sounds like at one moment: which files play, and how far into each. */
import { deskHeard, deskSpans, deskTrackAt } from "./deskReplay";
import type { ReplayShow, ReplayTrack } from "./replayData";

export type Sound = { readonly key: string; readonly url: string; readonly kind: "music" | "voice"; readonly offsetMs: number };

/** How long before its time a file is fetched, so it starts on time. Used until the station's `player.replayPreloadMs` is read. */
export const PRELOAD_MS = 10_000;

type Placed = { readonly atMs: number; readonly durationMs: number; readonly url: string | null };

function near(list: readonly Placed[], kind: Sound["kind"], positionMs: number, preloadMs: number): readonly Sound[] {
  return list.flatMap((item, index) => {
    const offsetMs = positionMs - item.atMs;
    if (item.url === null || offsetMs < -preloadMs || offsetMs >= item.durationMs) return [];
    return [{ key: `${kind}-${index}`, url: item.url, kind, offsetMs }];
  });
}

/** Where a scheduled song was first heard: not at all (`null`) when the desk covered all of it. */
function firstHeard(show: ReplayShow, track: ReplayTrack): number | null {
  if (show.desk === undefined) return track.atMs;
  let from = Math.max(0, track.atMs);
  for (const span of spans(show)) if (span.fromMs <= from && from < span.toMs) from = span.toMs;
  return from < Math.min(track.atMs + track.durationMs, show.durationMs) ? Math.max(from, track.atMs) : null;
}

/** The songs of a show as they were heard, with where each started: the schedule's and the desk's. */
export function listedSongs(show: ReplayShow): readonly ReplayTrack[] {
  const scheduled = show.tracks.flatMap((track) => {
    const atMs = track.isJingle ? null : firstHeard(show, track);
    return atMs === null ? [] : [{ ...track, atMs }];
  });
  if (show.desk === undefined) return scheduled;
  const fromDesk = deskHeard(show.desk).map(({ atMs, track }) => ({ atMs, durationMs: track.durationMs, title: track.title, artist: track.artist, coverUrl: track.coverUrl ?? null, isJingle: false, url: track.url }));
  return [...scheduled, ...fromDesk].sort((a, b) => a.atMs - b.atMs);
}

/** The files to hold at `positionMs`: those playing (offset 0 or more) and those about to (offset below 0). */
export function soundsAt(show: ReplayShow, positionMs: number, preloadMs: number = PRELOAD_MS): readonly Sound[] {
  // While the desk was heard, the schedule's music was not.
  const music = onDesk(show, positionMs) ? [] : near(show.tracks, "music", positionMs, preloadMs);
  return [...music, ...near(show.voice, "voice", positionMs, preloadMs)];
}

const spansOf = new WeakMap<ReplayShow, ReturnType<typeof deskSpans>>();

function spans(show: ReplayShow): ReturnType<typeof deskSpans> {
  if (show.desk === undefined) return [];
  let found = spansOf.get(show);
  if (found === undefined) spansOf.set(show, (found = deskSpans(show.desk, show.durationMs)));
  return found;
}

/** Whether the DJ desk is what was heard at `positionMs`. */
export function onDesk(show: ReplayShow, positionMs: number): boolean {
  return spans(show).some((span) => span.fromMs <= positionMs && positionMs < span.toMs);
}

/** The song heard at `positionMs` (the newest one when two overlap), jingles aside. */
export function trackAt(show: ReplayShow, positionMs: number): ReplayTrack | null {
  if (show.desk !== undefined && onDesk(show, positionMs)) {
    const heard = deskTrackAt(show.desk, positionMs);
    return heard === null ? null : { atMs: positionMs, durationMs: heard.durationMs, title: heard.title, artist: heard.artist, coverUrl: heard.coverUrl ?? null, isJingle: false, url: heard.url };
  }
  let found: ReplayTrack | null = null;
  for (const track of show.tracks) {
    if (!track.isJingle && track.atMs <= positionMs && positionMs < track.atMs + track.durationMs && (found === null || track.atMs >= found.atMs)) found = track;
  }
  return found;
}
