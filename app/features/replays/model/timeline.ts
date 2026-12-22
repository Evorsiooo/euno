/** What a replay sounds like at one moment: which files play, and how far into each. */
import { deskAt, deskSpans, deskTrackAt } from "./deskReplay";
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

/** The songs of a show as they were heard, with where each started: the schedule's outside the desk, and each desk load that was played. */
export function listedSongs(show: ReplayShow): readonly ReplayTrack[] {
  const scheduled = show.tracks.filter((track) => !track.isJingle && !onDesk(show, Math.max(0, track.atMs)));
  const { desk } = show;
  if (desk === undefined) return scheduled;
  const played = new Set<string>();
  const fromDesk = desk.events.flatMap((event) => {
    if (event.type !== "deck.play") return [];
    const state = deskAt(desk, event.atMs);
    const id = state.decks[event.payload["deckId"] === "B" ? "B" : "A"].trackId;
    const track = id === null ? undefined : desk.tracks[id];
    if (id === null || track === undefined || played.has(id)) return [];
    played.add(id);
    return [{ atMs: event.atMs, durationMs: track.durationMs, title: track.title, artist: track.artist, isJingle: false, url: track.url }];
  });
  return [...scheduled, ...fromDesk].sort((a, b) => a.atMs - b.atMs);
}

/** The files to hold at `positionMs`: those playing (offset 0 or more) and those about to (offset below 0). */
export function soundsAt(show: ReplayShow, positionMs: number, preloadMs: number = PRELOAD_MS): readonly Sound[] {
  // While the desk was heard, the schedule's music was not.
  const music = onDesk(show, positionMs) ? [] : near(show.tracks, "music", positionMs, preloadMs);
  return [...music, ...near(show.voice, "voice", positionMs, preloadMs)];
}

const spansOf = new WeakMap<ReplayShow, ReturnType<typeof deskSpans>>();

/** Whether the DJ desk is what was heard at `positionMs`. */
export function onDesk(show: ReplayShow, positionMs: number): boolean {
  if (show.desk === undefined) return false;
  let spans = spansOf.get(show);
  if (spans === undefined) spansOf.set(show, (spans = deskSpans(show.desk, show.durationMs)));
  return spans.some((span) => span.fromMs <= positionMs && positionMs < span.toMs);
}

/** The song heard at `positionMs` (the newest one when two overlap), jingles aside. */
export function trackAt(show: ReplayShow, positionMs: number): ReplayTrack | null {
  if (show.desk !== undefined && onDesk(show, positionMs)) {
    const heard = deskTrackAt(show.desk, positionMs);
    return heard === null ? null : { atMs: positionMs, durationMs: heard.durationMs, title: heard.title, artist: heard.artist, isJingle: false, url: heard.url };
  }
  let found: ReplayTrack | null = null;
  for (const track of show.tracks) {
    if (!track.isJingle && track.atMs <= positionMs && positionMs < track.atMs + track.durationMs && (found === null || track.atMs >= found.atMs)) found = track;
  }
  return found;
}
