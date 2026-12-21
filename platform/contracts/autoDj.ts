/**
 * Where the Auto-DJ keeps a channel's timeline and reads what it may play. The state is one JSON document per channel;
 * the caller parses it. A write is guarded by the revision it was based on, so of two requests that advance at the same
 * moment only one wins.
 */

import type { TrackCues } from "./library";
import type { PlaylistMode } from "./playlists";

/** A playlist Auto-DJ may take tracks from. */
export interface AutoDjPlaylist {
  readonly id: string;
  readonly mode: PlaylistMode;
  readonly interval: number | null;
  readonly weight: number;
  readonly jingleMode: boolean;
}

/** A track with where its audio is stored. `playlistId` is empty for a track taken straight from the library. */
export interface AutoDjTrackRow {
  readonly playlistId: string;
  readonly position: number;
  readonly id: string;
  readonly targetId: string;
  readonly objectKey: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly artistKey: string;
  readonly albumKey: string;
  readonly durationMs: number;
  readonly bpm: number | null;
  readonly energy: number | null;
  readonly camelotKey: string | null;
  readonly integratedLufs: number | null;
  readonly cues: TrackCues;
  readonly isJingle: boolean;
  readonly allowLoopMix: boolean;
}

export interface AutoDjStore {
  read(channelId: string): Promise<{ readonly revision: number; readonly stateJson: string | null }>;
  /** False when somebody else wrote since `expectedRevision` was read; nothing is written then. */
  save(channelId: string, stateJson: string, expectedRevision: number, nowUtcMs: number): Promise<boolean>;
  channelExists(channelId: string): Promise<boolean>;
  /** Enabled playlists that hold at least one track. */
  playlists(limit: number): Promise<readonly AutoDjPlaylist[]>;
  /** A random sample of up to `perPlaylist` tracks of each playlist. */
  sample(playlistIds: readonly string[], perPlaylist: number): Promise<readonly AutoDjTrackRow[]>;
  /** The tracks of one playlist in play order, starting after the given place and wrapping to the top. */
  inOrder(playlistId: string, after: { readonly position: number; readonly trackId: string } | null, limit: number): Promise<readonly AutoDjTrackRow[]>;
  /** A random sample of the whole library, for a station with no usable playlist. */
  librarySample(limit: number): Promise<readonly AutoDjTrackRow[]>;
}
