import type { NewStoredObject } from "./library";

/** What a stored picture can belong to. Each owner has at most one. */
export type PictureOwnerKind = "show" | "station_logo" | "track_cover" | "avatar";

export interface PictureObject {
  readonly storedObjectId: string;
  readonly targetId: string;
  readonly objectKey: string;
}

/** Which stored picture each owner shows (`image_refs`), next to the stored files themselves. */
export interface ImageStore {
  /** A stored picture with this content hash, or null. */
  findByHash(hash: string): Promise<PictureObject | null>;
  /**
   * Points the owner at a picture and drops the reservation it came from. `object` adds the stored file first; without it
   * the file must already be stored. False when the file disappeared in the meantime; nothing changes then.
   */
  attach(input: {
    readonly ownerKind: PictureOwnerKind;
    readonly ownerId: string;
    readonly storedObjectId: string;
    readonly object: NewStoredObject | null;
    readonly pendingId: string | null;
    readonly atUtcMs: number;
  }): Promise<boolean>;
  /** Takes these owners' pictures away, in one round trip to the database however many there are. */
  detach(ownerKind: PictureOwnerKind, ownerIds: readonly string[]): Promise<void>;
  /** The pictures of these owners; an owner without one is absent. */
  forOwners(ownerKind: PictureOwnerKind, ownerIds: readonly string[]): Promise<ReadonlyMap<string, PictureObject>>;
  /** Removes the rows of pictures nothing shows any more and returns them, so their files can be deleted. */
  releaseUnused(): Promise<readonly PictureObject[]>;
}
