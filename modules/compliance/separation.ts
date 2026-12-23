/**
 * Caps on how often one album or artist plays, on top of the Auto-DJ's own repeat windows. Pure.
 *
 * A cap never silences the station: when every candidate breaks one, the "most in the window" caps are dropped first,
 * then all of them.
 */
import type { PlayHistoryEntry, TrackCandidate, TrackSelectionContext, TrackSelector } from "../../core";

export interface PlayCaps {
  readonly windowMs: number;
  /** 0 means no limit, for each of the four. */
  readonly maxSongsPerAlbum: number;
  readonly maxAlbumSongsBackToBack: number;
  readonly maxSongsPerArtist: number;
  readonly maxArtistSongsBackToBack: number;
}

export const hasCaps = (caps: PlayCaps): boolean => caps.maxSongsPerAlbum + caps.maxAlbumSongsBackToBack + caps.maxSongsPerArtist + caps.maxArtistSongsBackToBack > 0;

type Key = "albumKey" | "artistKey";

/** How many of the latest songs share this album or artist. */
function inRow(latestFirst: readonly PlayHistoryEntry[], key: Key, value: string): number {
  const other = latestFirst.findIndex((entry) => entry[key] !== value);
  return other === -1 ? latestFirst.length : other;
}

function within(recent: readonly PlayHistoryEntry[], key: Key, value: string, max: number): boolean {
  return max === 0 || value === "" || recent.filter((entry) => entry[key] === value).length < max;
}

function inRowOk(latestFirst: readonly PlayHistoryEntry[], key: Key, value: string, max: number): boolean {
  return max === 0 || value === "" || inRow(latestFirst, key, value) < max;
}

/** The candidates the caps allow now. Jingles are never counted or held back. */
export function allowedByCaps(
  candidates: readonly TrackCandidate[],
  history: readonly PlayHistoryEntry[],
  nowUtcMs: number,
  caps: PlayCaps,
): readonly TrackCandidate[] {
  const songs = history.filter((entry) => !entry.isJingle).sort((a, b) => b.playedAtUtcMs - a.playedAtUtcMs);
  const recent = songs.filter((entry) => entry.playedAtUtcMs > nowUtcMs - caps.windowMs);
  const rows = (track: TrackCandidate) =>
    inRowOk(songs, "albumKey", track.albumKey, caps.maxAlbumSongsBackToBack) && inRowOk(songs, "artistKey", track.artistKey, caps.maxArtistSongsBackToBack);
  const counts = (track: TrackCandidate) =>
    within(recent, "albumKey", track.albumKey, caps.maxSongsPerAlbum) && within(recent, "artistKey", track.artistKey, caps.maxSongsPerArtist);
  for (const rule of [(track: TrackCandidate) => rows(track) && counts(track), rows]) {
    const allowed = candidates.filter((track) => track.isJingle || rule(track));
    if (allowed.some((track) => !track.isJingle)) return allowed;
  }
  return candidates;
}

export function capped(selector: TrackSelector, caps: PlayCaps): TrackSelector {
  return {
    id: `${selector.id}+caps`,
    selectNextTrack: (context: TrackSelectionContext) => {
      const allowed = (from: readonly TrackCandidate[]) => allowedByCaps(from, context.history, context.nowUtcMs, caps);
      let candidates = allowed(context.candidates);
      const current = context.currentTrack?.trackId;
      // The caps never leave only the song on air while there is another song: a cap gives way before a song repeats.
      if (candidates.every((track) => track.isJingle || track.trackId === current)) {
        const others = context.candidates.filter((track) => track.trackId !== current);
        if (others.some((track) => !track.isJingle)) candidates = allowed(others);
      }
      return selector.selectNextTrack({ ...context, candidates });
    },
  };
}
