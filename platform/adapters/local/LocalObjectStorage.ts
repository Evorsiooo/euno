import type {
  ByteRange,
  ObjectStorage,
  PresignedPutRequest,
  PresignedPutResult,
  StorageTargetConfig,
  StorageTargetId,
  StoredObjectHead,
} from "../../contracts";

interface LocalStoredObject {
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly etag: string;
}

interface PendingPresignGrant {
  readonly targetId: StorageTargetId;
  readonly key: string;
  readonly contentType: string;
  readonly maxBytes: number;
  readonly ifNoneMatchStar: boolean;
  readonly expiresAtUtcMs: number;
}

/** Configuration options for `LocalObjectStorage`. */
export interface LocalObjectStorageOptions {
  readonly targets: readonly StorageTargetConfig[];
  /** Optional clock source in UTC milliseconds for deterministic testing. */
  readonly nowFn?: () => number;
}

function validateSafeKey(key: string): string {
  if (typeof key !== "string" || key.length === 0 || key.startsWith("/") || key.includes("\\")) {
    throw new Error("Invalid object key: must be a non-empty relative path");
  }
  for (let i = 0; i < key.length; i += 1) {
    const code = key.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      throw new Error("Invalid object key: control characters are forbidden");
    }
  }
  const segments = key.split("/");
  if (segments.some((seg) => seg.length === 0 || seg === "." || seg === "..")) {
    throw new Error("Invalid object key: empty or traversal segments are forbidden");
  }
  return key;
}

function encodePathSegments(key: string): string {
  return key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

/**
 * Deterministic, vendor-free in-memory `ObjectStorage` adapter (ADR 0002, ADR 0003).
 *
 * Enforces multi-target priority overflow routing, `ifNoneMatchStar` write-once
 * preconditions, and exact inclusive byte-range reads.
 */
export class LocalObjectStorage implements ObjectStorage {
  private readonly targetConfigs = new Map<StorageTargetId, StorageTargetConfig>();
  private readonly buckets = new Map<StorageTargetId, Map<string, LocalStoredObject>>();
  private readonly grants = new Map<string, PendingPresignGrant>();
  private readonly nowFn: () => number;
  private nextGrantSeq = 1;

  constructor(options: LocalObjectStorageOptions) {
    if (options.targets.length === 0) {
      throw new Error("LocalObjectStorage requires at least one StorageTargetConfig");
    }
    for (const target of options.targets) {
      if (target.targetId.trim().length === 0) {
        throw new Error("StorageTargetConfig.targetId must be non-empty");
      }
      if (!Number.isFinite(target.softCapBytes) || target.softCapBytes < 0) {
        throw new RangeError(`softCapBytes for "${target.targetId}" must be non-negative`);
      }
      if (this.targetConfigs.has(target.targetId)) {
        throw new Error(`Duplicate storage targetId: ${target.targetId}`);
      }
      this.targetConfigs.set(target.targetId, { ...target });
      this.buckets.set(target.targetId, new Map());
    }
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  /**
   * Selects the highest-priority enabled target (lowest `priority` number) where
   * `usedBytes + incomingBytes <= softCapBytes`. Throws if no target fits.
   */
  async selectWritableTarget(incomingBytes: number): Promise<StorageTargetConfig> {
    if (!Number.isFinite(incomingBytes) || incomingBytes < 0) {
      throw new RangeError("incomingBytes must be a non-negative finite number");
    }
    const candidates = [...this.targetConfigs.values()]
      .filter((target) => target.enabled)
      .sort(
        (a, b) =>
          a.priority - b.priority || a.targetId.localeCompare(b.targetId),
      );

    for (const candidate of candidates) {
      const usedBytes = this.computeUsedBytes(candidate.targetId);
      if (usedBytes + incomingBytes <= candidate.softCapBytes) {
        return candidate;
      }
    }
    throw new Error(`No enabled writable storage target has capacity for ${incomingBytes} bytes`);
  }

  /** Mints a single-use local presigned PUT descriptor enforcing size, type, and TTL. */
  async createPresignedPut(request: PresignedPutRequest): Promise<PresignedPutResult> {
    const target = this.requireTarget(request.targetId);
    if (!target.enabled) {
      throw new Error(`Storage target "${request.targetId}" is disabled`);
    }
    if (!Number.isFinite(request.maxBytes) || request.maxBytes <= 0) {
      throw new RangeError("PresignedPutRequest.maxBytes must be a positive finite number");
    }
    if (!Number.isFinite(request.expiresInSeconds) || request.expiresInSeconds <= 0) {
      throw new RangeError("PresignedPutRequest.expiresInSeconds must be a positive finite number");
    }
    if (request.contentType.trim().length === 0) {
      throw new Error("PresignedPutRequest.contentType must be non-empty");
    }
    const safeKey = validateSafeKey(request.key);
    const nowUtcMs = Math.trunc(this.nowFn());
    const expiresAtUtcMs = nowUtcMs + Math.trunc(request.expiresInSeconds * 1_000);
    const token = `grant-${this.nextGrantSeq++}`;
    const uploadUrl = `local://upload/${encodeURIComponent(target.targetId)}/${encodePathSegments(safeKey)}?token=${token}`;

    this.grants.set(uploadUrl, {
      targetId: target.targetId,
      key: safeKey,
      contentType: request.contentType.trim(),
      maxBytes: Math.trunc(request.maxBytes),
      ifNoneMatchStar: request.ifNoneMatchStar,
      expiresAtUtcMs,
    });

    return {
      targetId: target.targetId,
      key: safeKey,
      uploadUrl,
      expiresAtUtcMs,
    };
  }

  /**
   * Simulates a client uploading directly to a minted `uploadUrl`, enforcing grant
   * expiry, content-type, byte ceiling, and `ifNoneMatchStar` write-once semantics.
   */
  async putFromPresignedUrl(
    uploadUrl: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<StoredObjectHead> {
    const grant = this.grants.get(uploadUrl);
    if (!grant) {
      throw new Error("Invalid or already-consumed presigned upload URL");
    }
    this.grants.delete(uploadUrl);

    if (Math.trunc(this.nowFn()) > grant.expiresAtUtcMs) {
      throw new Error("Presigned upload URL has expired");
    }
    if (bytes.byteLength > grant.maxBytes) {
      throw new Error(`Upload exceeds maxBytes (${bytes.byteLength} > ${grant.maxBytes})`);
    }
    if (contentType.trim() !== grant.contentType) {
      throw new Error(`Content-Type mismatch: expected "${grant.contentType}"`);
    }
    return this.putObject(grant.targetId, grant.key, bytes, {
      contentType: grant.contentType,
      ifNoneMatchStar: grant.ifNoneMatchStar,
    });
  }

  /** Stores an object directly in `targetId`, rejecting overwrites if `ifNoneMatchStar` is true. */
  async putObject(
    targetId: StorageTargetId,
    key: string,
    bytes: Uint8Array,
    options: { readonly contentType?: string; readonly ifNoneMatchStar?: boolean } = {},
  ): Promise<StoredObjectHead> {
    this.requireTarget(targetId);
    const safeKey = validateSafeKey(key);
    const bucket = this.requireBucket(targetId);

    if (options.ifNoneMatchStar === true && bucket.has(safeKey)) {
      throw new Error(`PreconditionFailed: object "${targetId}/${safeKey}" already exists`);
    }
    const copy = new Uint8Array(bytes);
    const etag = `"local-${copy.byteLength}-${this.nowFn()}"`;
    const contentType = options.contentType ?? "application/octet-stream";
    bucket.set(safeKey, { bytes: copy, contentType, etag });

    return {
      targetId,
      key: safeKey,
      bytes: copy.byteLength,
      etag,
      contentType,
    };
  }

  /** Reads stored object metadata or `null` if missing. */
  async head(targetId: StorageTargetId, key: string): Promise<StoredObjectHead | null> {
    this.requireTarget(targetId);
    const safeKey = validateSafeKey(key);
    const entry = this.requireBucket(targetId).get(safeKey);
    if (!entry) {
      return null;
    }
    return {
      targetId,
      key: safeKey,
      bytes: entry.bytes.byteLength,
      etag: entry.etag,
      contentType: entry.contentType,
    };
  }

  /** Reads an exact inclusive byte slice (`startByte..endByte`) from `targetId`/`key`. */
  async readRange(targetId: StorageTargetId, key: string, range: ByteRange): Promise<Uint8Array> {
    this.requireTarget(targetId);
    const safeKey = validateSafeKey(key);
    if (
      !Number.isInteger(range.startByte) ||
      !Number.isInteger(range.endByte) ||
      range.startByte < 0 ||
      range.endByte < range.startByte
    ) {
      throw new RangeError("ByteRange must satisfy 0 <= startByte <= endByte with integer bounds");
    }
    const entry = this.requireBucket(targetId).get(safeKey);
    if (!entry) {
      throw new Error(`Object not found: ${targetId}/${safeKey}`);
    }
    if (range.startByte >= entry.bytes.byteLength) {
      return new Uint8Array(0);
    }
    const endExclusive = Math.min(entry.bytes.byteLength, range.endByte + 1);
    return entry.bytes.slice(range.startByte, endExclusive);
  }

  /** Deletes `key` from `targetId` idempotently. */
  async delete(targetId: StorageTargetId, key: string): Promise<void> {
    this.requireTarget(targetId);
    const safeKey = validateSafeKey(key);
    this.requireBucket(targetId).delete(safeKey);
  }

  /** Builds the public URL for `targetId`/`key`. */
  getPublicUrl(targetId: StorageTargetId, key: string): string {
    const target = this.requireTarget(targetId);
    const safeKey = validateSafeKey(key);
    const base = target.publicBaseUrl.replace(/\/+$/, "");
    return `${base}/${encodePathSegments(safeKey)}`;
  }

  private computeUsedBytes(targetId: StorageTargetId): number {
    const bucket = this.requireBucket(targetId);
    let total = 0;
    for (const entry of bucket.values()) {
      total += entry.bytes.byteLength;
    }
    return total;
  }

  private requireTarget(targetId: StorageTargetId): StorageTargetConfig {
    const target = this.targetConfigs.get(targetId);
    if (!target) {
      throw new Error(`Unknown storage targetId: ${targetId}`);
    }
    return target;
  }

  private requireBucket(targetId: StorageTargetId): Map<string, LocalStoredObject> {
    const bucket = this.buckets.get(targetId);
    if (!bucket) {
      throw new Error(`Unknown storage targetId: ${targetId}`);
    }
    return bucket;
  }
}
