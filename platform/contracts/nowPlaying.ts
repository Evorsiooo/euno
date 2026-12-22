/**
 * What the station is playing right now, as the public now-playing route shows it. The Auto-DJ `advance` step (and
 * the live studio) write it when the track changes; the route only reads it. The row holds nothing private: no file
 * location, no account, no listener data.
 */

export type NowPlayingMode = "live" | "auto_dj" | "offline";

export interface NowPlayingTrack {
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly durationMs: number;
  /** When the track started, in UTC milliseconds, so a page can show elapsed time against the server clock. */
  readonly startedAtUtcMs: number;
  /** The public address of the track's cover picture, when it has one. */
  readonly coverUrl?: string | null;
}

export interface NowPlayingSnapshot {
  readonly mode: NowPlayingMode;
  /** Null when nothing is playing, or when the playing track is a jingle hidden by Jingle Mode. */
  readonly track: NowPlayingTrack | null;
  /** True while a live show has its voice connection open. */
  readonly voiceLive: boolean;
}

export interface NowPlayingStore {
  /** The last snapshot written for the channel, with the time it was written; null when none was written or the row is damaged. */
  read(channelId: string): Promise<{ readonly snapshot: NowPlayingSnapshot; readonly updatedAtUtcMs: number } | null>;
  write(channelId: string, snapshot: NowPlayingSnapshot, nowUtcMs: number): Promise<void>;
  /** For the Auto-DJ: writes unless the row is a live show's, decided by the database in the same step. */
  writeUnlessLive(channelId: string, snapshot: NowPlayingSnapshot, nowUtcMs: number): Promise<void>;
}
