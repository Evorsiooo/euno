/**
 * Where the Auto-DJ keeps a channel's timeline and reads what it may play. The state is one JSON document per channel;
 * the caller parses it. A write is guarded by the revision it was based on, so of two requests that advance at the same
 * moment only one wins.
 */

import type { PlayHours } from "../../core";
import type { TrackCues } from "./library";
import type { PlaylistMode } from "./playlists";

/** A playlist Auto-DJ may take tracks from. */
export interface AutoDjPlaylist {
  readonly id: string;
  readonly mode: PlaylistMode;
  readonly interval: number | null;
  readonly weight: number;
  readonly jingleMode: boolean;
  readonly hours: PlayHours | null;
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
  readonly beatOffsetMs: number | null;
  readonly integratedLufs: number | null;
  readonly cues: TrackCues;
  readonly isJingle: boolean;
  readonly allowLoopMix: boolean;
}

/** Where a playlist was left; `after` is null for one that has not played yet. */
export interface AutoDjCursor {
  readonly playlistId: string;
  readonly after: { readonly position: number; readonly trackId: string } | null;
}

export interface AutoDjStore {
  /** Every channel that has a timeline. */
  channels(): Promise<readonly string[]>;
  read(channelId: string): Promise<{ readonly revision: number; readonly stateJson: string | null }>;
  /** False when somebody else wrote since `expectedRevision` was read; nothing is written then. */
  save(channelId: string, stateJson: string, expectedRevision: number, nowUtcMs: number): Promise<boolean>;
  channelExists(channelId: string): Promise<boolean>;
  /** Enabled playlists that hold at least one track. */
  playlists(limit: number): Promise<readonly AutoDjPlaylist[]>;
  /** A random sample of up to `perPlaylist` tracks of each playlist. */
  sample(playlistIds: readonly string[], perPlaylist: number): Promise<readonly AutoDjTrackRow[]>;
  /** Up to `perPlaylist` tracks of each playlist in play order, starting after its cursor and wrapping to the top. */
  inOrder(cursors: readonly AutoDjCursor[], perPlaylist: number): Promise<readonly AutoDjTrackRow[]>;
  /** One track by id, or null. */
  track(id: string): Promise<AutoDjTrackRow | null>;
  /** A random sample of the library for a station with no rotation playlist: no jingles, nothing from "every X" playlists. */
  librarySample(limit: number): Promise<readonly AutoDjTrackRow[]>;
}
