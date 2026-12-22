/** One thing the station played. */
export interface PlayedTrack {
  readonly startedAtUtcMs: number;
  readonly trackId: string;
  readonly title: string;
  readonly artist: string;
  readonly durationMs: number;
  readonly isJingle: boolean;
  /** The live DJ's name, or null when Auto-DJ played it. */
  readonly djName: string | null;
}

export interface PlayHistoryQuery {
  readonly channelId: string;
  readonly fromUtcMs?: number;
  /** Only tracks that started before this. */
  readonly beforeUtcMs: number;
  readonly includeJingles: boolean;
  readonly limit: number;
}

/** The play history in the app's own database. */
export interface PlayHistoryStore {
  /** Adds tracks and, in the same step, drops entries that started before `keepFromUtcMs`. */
  record(channelId: string, tracks: readonly PlayedTrack[], keepFromUtcMs: number): Promise<void>;
  /** Replaces every entry that starts after `afterUtcMs`: a live DJ changed what comes next. */
  replaceAfter(channelId: string, afterUtcMs: number, tracks: readonly PlayedTrack[]): Promise<void>;
  /** Adds a track the live desk made heard, unless it was added less than its own length ago. */
  recordHeard(channelId: string, track: PlayedTrack): Promise<void>;
  /** Drops the Auto-DJ entries that start and end within `[fromUtcMs, toUtcMs]`: the live desk played instead. */
  dropUnheard(channelId: string, fromUtcMs: number, toUtcMs: number): Promise<void>;
  /** Newest first. */
  list(query: PlayHistoryQuery): Promise<readonly PlayedTrack[]>;
}
