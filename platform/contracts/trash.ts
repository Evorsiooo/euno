/** A track waiting in the trash. */
export interface TrashedTrack {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  readonly durationMs: number;
  /** The size of its audio. */
  readonly bytes: number;
  readonly deletedAtUtcMs: number;
}

/** A trashed track and the audio it holds, for choosing what to delete first. */
export interface OldTrash {
  readonly id: string;
  readonly storedObjectId: string;
  readonly bytes: number;
}

/** A stored object that no track refers to any more, ready to be removed from its bucket. */
export interface UnusedObject {
  readonly storedObjectId: string;
  readonly targetId: string;
  readonly objectKey: string;
}

export interface Purged {
  /** The tracks that were in the trash and are now gone for good. */
  readonly trackIds: readonly string[];
  readonly unused: readonly UnusedObject[];
}

/** The song trash: where every removed track waits until it is put back or deleted for good. */
export interface TrashStore {
  /** Moves the tracks here: they leave the library and every playlist, their audio stays. Unknown ids are ignored. */
  add(ids: readonly string[], nowUtcMs: number): Promise<void>;
  /** Puts trashed tracks back, into the playlists they were in that still exist. Returns how many came back. */
  restore(ids: readonly string[]): Promise<number>;
  /** Most recently removed first. */
  list(query: { readonly after?: { readonly deletedAtUtcMs: number; readonly id: string }; readonly limit: number }): Promise<readonly TrashedTrack[]>;
  /** The longest-trashed first: every one, only those removed before a time, or only those that free space on one storage. */
  oldest(query: { readonly before?: number; readonly targetId?: string; readonly limit: number }): Promise<readonly OldTrash[]>;
  /** How many tracks are in the trash. */
  count(): Promise<number>;
  /** Bytes purging the whole trash would free, per storage: audio that no track in the library uses. */
  bytesByTarget(): Promise<ReadonlyMap<string, number>>;
  /**
   * Removes tracks for good. Stored audio nothing refers to afterwards leaves the inventory in the same step and is
   * noted for removal, so no new track can point at it and the clean-up sweep retries if its bytes cannot be removed
   * now. Returns that audio, and which tracks are now gone. Ids not in the trash are ignored.
   */
  purge(ids: readonly string[], nowUtcMs: number, retryAtUtcMs: number): Promise<Purged>;
  /** Drops those notes once the bytes are gone from the bucket. */
  forgetObjects(storedObjectIds: readonly string[]): Promise<void>;
}
