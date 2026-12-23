/**
 * The track library (ux-spec 5.2): one row per track that finished `finalize`. A track points at its stored audio
 * (`stored_objects`) and carries the tags, cue points and flags the admin can edit. The Preparing and Failed states of
 * a file live only in the Add tracks panel; a track exists here once it is stored and checked.
 */

export interface TrackCues {
  /** Where playback starts, the intro ends, the outro starts and the track ends, in whole milliseconds from the start. Null when not set. */
  readonly startMs: number | null;
  readonly introMs: number | null;
  readonly outroMs: number | null;
  readonly endMs: number | null;
}

/** What a track is, as the library holds it. */
export interface Track {
  readonly id: string;
  readonly storedObjectId: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  /** Lower-case, trimmed copies used by repeat avoidance (`core/automix`). Empty when the tag is empty. */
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
  readonly createdAtUtcMs: number;
  /** Set when the track was taken off the air: listeners never hear it until it is put back. */
  readonly blocked?: boolean;
}

/** The fields a new track needs; the store adds `id` and `createdAtUtcMs`. */
export type NewTrack = Omit<Track, "id" | "createdAtUtcMs" | "artistKey" | "albumKey"> & { readonly id: string; readonly createdAtUtcMs: number };

/** The fields the admin may change on a track. */
export interface TrackEdit {
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly cues: TrackCues;
  readonly isJingle: boolean;
  readonly allowLoopMix: boolean;
}

export interface TrackQuery {
  /** Leave out tracks taken off the air. */
  readonly onAirOnly?: boolean;
  /** Part of the title, artist or album, any case. */
  readonly search?: string;
  readonly jingle?: boolean;
  /** Keyset position: continue after this track in newest-first order. */
  readonly after?: { readonly createdAtUtcMs: number; readonly id: string };
  readonly limit: number;
}

/** A stored object that no track refers to any more, ready to be removed from its bucket. */
export interface UnusedObject {
  readonly storedObjectId: string;
  readonly targetId: string;
  readonly objectKey: string;
}

export interface LibraryStore {
  add(track: NewTrack): Promise<void>;
  get(id: string): Promise<Track | null>;
  /** Where a track's audio is stored. Null when the track does not exist. */
  audioOf(id: string): Promise<{ readonly targetId: string; readonly objectKey: string } | null>;
  audioOfMany(ids: readonly string[]): Promise<ReadonlyMap<string, { readonly targetId: string; readonly objectKey: string }>>;
  /** Newest first. */
  list(query: TrackQuery): Promise<readonly Track[]>;
  /** False when the track does not exist. */
  edit(id: string, edit: TrackEdit): Promise<boolean>;
  /** Takes a track off the air or puts it back. False when there is no such track. */
  setBlocked(id: string, blocked: boolean): Promise<boolean>;
  /**
   * Removes the tracks. Stored audio nothing refers to afterwards leaves the inventory in the same step and is noted for
   * removal, so no new track can point at it and the clean-up sweep retries if its bytes cannot be removed now. Returns
   * that audio. Unknown ids are ignored.
   */
  remove(ids: readonly string[], nowUtcMs: number, retryAtUtcMs: number): Promise<readonly UnusedObject[]>;
  /** Drops the notes once the bytes are gone from the bucket. */
  forgetObjects(storedObjectIds: readonly string[]): Promise<void>;
  /** Which of these tracks are in a playlist that a show from `fromDate` (`YYYY-MM-DD`) on plays. */
  scheduled(ids: readonly string[], fromDate: string): Promise<ReadonlySet<string>>;
}

/** How text is folded for searching: one Unicode form, lower case. The database cannot lower-case anything but plain letters. */
export function foldText(text: string): string {
  return text.normalize("NFC").toLowerCase();
}

/** What a search looks through. */
export function searchText(title: string, artist: string, album: string): string {
  return foldText(`${title}\n${artist}\n${album}`);
}

/** The lower-case, trimmed key repeat avoidance compares. */
export function tagKey(tag: string): string {
  return tag.trim().toLowerCase();
}

/** A reserved upload: the bytes are expected at `objectKey` and are not a track until `finalize` checks them. */
export interface PendingUpload {
  readonly id: string;
  readonly targetId: string;
  readonly objectKey: string;
  readonly expectedBytes: number;
  readonly contentType: string;
  readonly createdByUserId: string;
  readonly expiresAtUtcMs: number;
  readonly createdAtUtcMs: number;
}

/** Audio already stored, found by its content hash. */
export interface KnownObject {
  readonly storedObjectId: string;
  readonly targetId: string;
  readonly objectKey: string;
  readonly hash: string;
  /** The oldest track that uses it, when there is one. */
  readonly trackId?: string | null;
}

/** A stored object that `finalize` adds together with its first track. */
export interface NewStoredObject {
  readonly id: string;
  readonly targetId: string;
  readonly objectKey: string;
  readonly hash: string;
  readonly bytes: number;
  readonly contentType: string;
  readonly createdAtUtcMs: number;
}

export interface UploadStore {
  /** The stored objects that have these content hashes (any bucket). */
  findByHash(hashes: readonly string[]): Promise<readonly KnownObject[]>;
  addPending(pending: PendingUpload): Promise<void>;
  getPending(id: string): Promise<PendingUpload | null>;
  /**
   * One atomic step: adds the stored object (when `object` is not null), adds the track and removes the reservation.
   * False when the track's audio is not in the inventory, so nothing was written.
   */
  commit(input: { readonly pendingId: string; readonly object: NewStoredObject | null; readonly track: NewTrack }): Promise<boolean>;
  dropPending(id: string): Promise<void>;
}
