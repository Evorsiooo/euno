import type { PlayHours } from "../../core";

/**
 * Playlists (ux-spec 5.3): what Auto-DJ plays and how. A playlist has a mode, an optional number X for the two
 * "once per X" modes, a weight for general rotation, Jingle Mode (its tracks are not shown in Now playing or History)
 * and an on or off status. At most one playlist is the fallback.
 */

export const PLAYLIST_MODES = ["general", "once_per_x_songs", "once_per_x_minutes", "sequential", "fallback"] as const;
export type PlaylistMode = (typeof PLAYLIST_MODES)[number];

export function isPlaylistMode(value: unknown): value is PlaylistMode {
  return typeof value === "string" && (PLAYLIST_MODES as readonly string[]).includes(value);
}

/** The modes that carry a number X. */
export function modeHasInterval(mode: PlaylistMode): boolean {
  return mode === "once_per_x_songs" || mode === "once_per_x_minutes";
}

export interface Playlist {
  readonly id: string;
  readonly name: string;
  readonly mode: PlaylistMode;
  /** The X of "once per X songs" or "once per X minutes"; null for the other modes. */
  readonly interval: number | null;
  readonly weight: number;
  readonly jingleMode: boolean;
  readonly enabled: boolean;
  /** "When it plays"; null means all the time. */
  readonly hours: PlayHours | null;
  /** Tracks that exist in the Library and are in this playlist. */
  readonly trackCount: number;
  /** How long those tracks play, added up. */
  readonly totalDurationMs: number;
  readonly createdAtUtcMs: number;
}

/** What the admin sets on a playlist. */
export interface PlaylistDraft {
  readonly name: string;
  readonly mode: PlaylistMode;
  readonly interval: number | null;
  readonly weight: number;
  readonly jingleMode: boolean;
  readonly enabled: boolean;
  /** Left out keeps what is stored (a new playlist then plays all the time). */
  readonly hours?: PlayHours | null;
}

/** The part of a track the playlist screen shows. */
export interface PlaylistTrack {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly durationMs: number;
  readonly isJingle: boolean;
  /** Where it sits in the playlist; the continue marker of a page. */
  readonly position: number;
}

export interface PlaylistStore {
  /** Name order (case folded for plain letters), at most `limit`. */
  list(limit: number): Promise<readonly Playlist[]>;
  count(): Promise<number>;
  get(id: string): Promise<Playlist | null>;
  /** "fallback_taken" when another playlist already is the fallback. */
  create(id: string, draft: PlaylistDraft, nowUtcMs: number): Promise<"created" | "fallback_taken">;
  update(id: string, draft: PlaylistDraft): Promise<"done" | "not_found" | "fallback_taken">;
  /** Removes the playlist and its track list; the tracks stay in the Library. False when it does not exist. */
  delete(id: string): Promise<boolean>;
  /** In play order. */
  tracks(id: string, page: { readonly after?: { readonly position: number; readonly trackId: string }; readonly limit: number }): Promise<readonly PlaylistTrack[]>;
  trackTotal(id: string): Promise<number>;
  /** Adds the tracks at the end, in the given order. Tracks already in the playlist or missing from the Library are skipped. Returns how many were added. */
  addTracks(id: string, trackIds: readonly string[]): Promise<number>;
  removeTracks(id: string, trackIds: readonly string[]): Promise<void>;
  /** Swaps the track with its neighbour. False when it is already at that end or not in the playlist. */
  moveTrack(id: string, trackId: string, direction: "up" | "down"): Promise<boolean>;
  /** The playlist names each track is in, for the Library's Playlists column. Tracks in none are left out. */
  namesForTracks(trackIds: readonly string[]): Promise<ReadonlyMap<string, readonly string[]>>;
  /** Whether the track is in a playlist with Jingle Mode on, so it is not named to listeners. */
  inJingleMode(trackId: string): Promise<boolean>;
}
