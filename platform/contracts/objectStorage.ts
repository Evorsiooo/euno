/**
 * Multi-bucket object storage contract supporting pool/overflow routing (ADR 0002, ADR 0003).
 *
 * Every stored asset records its `storageTargetId` so uploads overflow cleanly
 * across configured buckets once soft caps are reached, while existing assets
 * remain addressable via their original target's public CDN URL.
 */

export type StorageTargetId = string;

export type StorageProviderKind = "r2" | "b2" | "tigris" | "s3" | "local";

export interface StorageTargetConfig {
  readonly targetId: StorageTargetId;
  readonly provider: StorageProviderKind;
  readonly publicBaseUrl: string;
  /** Soft byte ceiling triggering overflow routing to the next configured target. */
  readonly softCapBytes: number;
  readonly priority: number;
  readonly enabled: boolean;
}

export interface ByteRange {
  /** Inclusive zero-based byte offset. */
  readonly startByte: number;
  /** Inclusive end byte offset. */
  readonly endByte: number;
}

export interface PresignedPutRequest {
  readonly targetId: StorageTargetId;
  readonly key: string;
  readonly contentType: string;
  /** The upload's length in bytes. The S3 link signs it as `content-length`, so it means exactly this many, not at most. */
  readonly maxBytes: number;
  readonly expiresInSeconds: number;
  /** Enforces write-once content-addressed semantics where supported. */
  readonly ifNoneMatchStar: boolean;
}

export interface PresignedPutResult {
  readonly targetId: StorageTargetId;
  readonly key: string;
  readonly uploadUrl: string;
  readonly expiresAtUtcMs: number;
}

export interface StoredObjectHead {
  readonly targetId: StorageTargetId;
  readonly key: string;
  readonly bytes: number;
  readonly etag: string | null;
  readonly contentType: string | null;
}

/**
 * One target's bytes when they are neither behind an S3 API nor a bucket binding (a server's own disk). The pooled
 * adapter keeps deciding which target is used; keys reach these methods already checked (`sanitizeObjectKey`).
 */
export interface ObjectBackend {
  /** A link that takes exactly `maxBytes` bytes of `contentType` until it expires, like `ObjectStorage.createPresignedPut`. */
  presignPut(request: PresignedPutRequest, nowUtcMs: number): Promise<{ readonly uploadUrl: string; readonly expiresAtUtcMs: number }>;
  head(key: string): Promise<{ readonly bytes: number; readonly etag: string; readonly contentType: string | null } | null>;
  readRange(key: string, range: ByteRange): Promise<Uint8Array>;
  /** Deleting a key that holds nothing succeeds. */
  delete(key: string): Promise<void>;
}

export interface ObjectStorage {
  /** Every target with the admin's current settings applied. */
  listTargets(): Promise<readonly StorageTargetConfig[]>;
  /** Selects the highest-priority enabled bucket with capacity for `incomingBytes`. */
  selectWritableTarget(incomingBytes: number): Promise<StorageTargetConfig>;
  createPresignedPut(request: PresignedPutRequest): Promise<PresignedPutResult>;
  head(targetId: StorageTargetId, key: string): Promise<StoredObjectHead | null>;
  /** Reads an exact byte slice (used at `finalize` for structural magic-byte checks). */
  readRange(targetId: StorageTargetId, key: string, range: ByteRange): Promise<Uint8Array>;
  delete(targetId: StorageTargetId, key: string): Promise<void>;
  /** Deletes many at the cost of reading the list of storages once. A host limits how much one request may do. */
  deleteAll?(files: readonly { readonly targetId: StorageTargetId; readonly key: string }[]): Promise<void>;
  getPublicUrl(targetId: StorageTargetId, key: string): string;
  /**
   * Makes the kept list of storages good enough to build addresses: call it with the storages about to be named,
   * before `getPublicUrl`, which cannot wait for anything. The list is read again when it is old or misses one of
   * them, or always with `true`.
   */
  refresh?(need?: true | readonly StorageTargetId[]): Promise<void>;
}
