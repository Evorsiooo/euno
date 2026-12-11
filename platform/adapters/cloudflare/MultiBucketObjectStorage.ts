import type {
  ByteRange, ObjectStorage, PresignedPutRequest, PresignedPutResult,
  StorageTargetConfig, StorageTargetId, StoredObjectHead,
} from "../../contracts";
import { sanitizeObjectKey } from "../../contracts";
import { SERVER_GROUP } from "../../settings";
import {
  createSigV4PresignedPut, encodeS3Path,
  signSigV4HeaderRequest, validateS3Config, type S3SigV4Config,
} from "./sigV4";

const MAX_SIGV4_EXPIRES_SECONDS = 604_800;

/** Storage target wiring binding a `StorageTargetConfig` to an R2 binding and/or S3 SigV4 config. */
export interface StorageTargetBinding {
  readonly config: StorageTargetConfig;
  readonly bucket?: R2Bucket;
  readonly s3?: S3SigV4Config;
}

/** Configuration options for `MultiBucketObjectStorage`. */
export interface MultiBucketObjectStorageOptions {
  readonly targets: readonly StorageTargetBinding[];
  /** Returns currently committed + reserved bytes for `targetId` (e.g. from D1 inventory). */
  readonly getTargetUsedBytes: (targetId: StorageTargetId) => Promise<number>;
  /** Optional HTTP fetch implementation for S3-compatible overflow targets. */
  readonly fetchFn?: typeof fetch;
  /** Fixed timeout (ms) for S3 HTTP requests when no `timeoutMsFn` is given (default: the `server` seed default). */
  readonly timeoutMs?: number;
  /** Admin setting (`server.storageRequestTimeoutMs`), read on every request. */
  readonly timeoutMsFn?: () => Promise<number>;
  /** Optional clock source in UTC milliseconds for deterministic testing. */
  readonly nowFn?: () => number;
}

function validateTargetBinding(binding: StorageTargetBinding): void {
  const { config, bucket, s3 } = binding;
  if (config.targetId.trim().length === 0) {
    throw new Error("StorageTargetConfig.targetId must be non-empty");
  }
  if (!Number.isFinite(config.softCapBytes) || config.softCapBytes < 0) {
    throw new RangeError(`softCapBytes for "${config.targetId}" must be non-negative`);
  }
  if (!Number.isFinite(config.priority)) {
    throw new RangeError(`priority for "${config.targetId}" must be finite`);
  }
  const publicUrl = new URL(config.publicBaseUrl);
  if (publicUrl.protocol !== "https:" && publicUrl.protocol !== "http:") {
    throw new Error(`publicBaseUrl for "${config.targetId}" must use http or https`);
  }
  if (!bucket && !s3) {
    throw new Error(`Storage target "${config.targetId}" requires an R2Bucket binding or s3 config`);
  }
  if (s3 !== undefined) {
    validateS3Config(s3);
  }
}

function validateByteRange(range: ByteRange): { startByte: number; endByte: number; length: number } {
  if (!Number.isInteger(range.startByte) || !Number.isInteger(range.endByte) || range.startByte < 0 || range.endByte < range.startByte) {
    throw new RangeError("ByteRange must satisfy 0 <= startByte <= endByte with integer bounds");
  }
  return { startByte: range.startByte, endByte: range.endByte, length: range.endByte - range.startByte + 1 };
}

function validatePresignRequest(request: PresignedPutRequest): void {
  if (!Number.isFinite(request.maxBytes) || request.maxBytes <= 0) {
    throw new RangeError("PresignedPutRequest.maxBytes must be a positive finite number");
  }
  if (!Number.isFinite(request.expiresInSeconds) || request.expiresInSeconds < 1 || request.expiresInSeconds > MAX_SIGV4_EXPIRES_SECONDS) {
    throw new RangeError(`PresignedPutRequest.expiresInSeconds must be between 1 and ${MAX_SIGV4_EXPIRES_SECONDS}`);
  }
  if (request.contentType.trim().length === 0) {
    throw new Error("PresignedPutRequest.contentType must be non-empty");
  }
}

async function cancelBodySafely(res: Response): Promise<void> {
  if (res.body !== null) await res.body.cancel();
}

async function assertValidRangeResponse(res: Response, expectedBytes: number, label: string): Promise<void> {
  if (res.status === 404) {
    await cancelBodySafely(res);
    throw new Error(`Object not found: ${label}`);
  }
  if (res.status !== 206) {
    await cancelBodySafely(res);
    throw new Error(`S3 range GET expected 206 Partial Content but got ${res.status} for ${label}`);
  }
  const contentRange = res.headers.get("content-range");
  const rangeMatch = contentRange === null ? null : /^bytes (\d+)-(\d+)\/(?:\d+|\*)$/.exec(contentRange);
  if (rangeMatch !== null && Number(rangeMatch[2]) - Number(rangeMatch[1]) + 1 > expectedBytes) {
    await cancelBodySafely(res);
    throw new Error(`S3 range GET content-range (${contentRange}) exceeds ${expectedBytes} bytes for ${label}`);
  }
  const rawLength = res.headers.get("content-length");
  if (rawLength !== null) {
    const declared = Number(rawLength);
    if (!Number.isFinite(declared) || declared < 0 || declared > expectedBytes) {
      await cancelBodySafely(res);
      throw new Error(`S3 range GET content-length (${rawLength}) exceeds ${expectedBytes} bytes for ${label}`);
    }
  }
}

function concatByteChunks(chunks: readonly Uint8Array[], total: number): Uint8Array {
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

async function readBoundedResponseBytes(res: Response, maxBytes: number, label: string): Promise<Uint8Array> {
  if (res.body === null) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new Error(`S3 range GET exceeded expected ${maxBytes} bytes for ${label}`);
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`S3 range GET exceeded expected ${maxBytes} bytes for ${label}`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return concatByteChunks(chunks, total);
}

/**
 * Multi-bucket `ObjectStorage` adapter supporting R2 primary + S3/B2/Tigris overflow
 * routing (ADR 0002, ADR 0003).
 *
 * Evaluates enabled targets in ascending `priority` order (`0`/`1` highest priority first),
 * uses R2 bindings directly for `head`/`readRange`/`delete` when attached, and signs
 * presigned `PUT` URLs via WebCrypto HMAC-SHA256 SigV4 without AWS SDK dependencies.
 */
export class MultiBucketObjectStorage implements ObjectStorage {
  private readonly targets = new Map<StorageTargetId, StorageTargetBinding>();
  private readonly getTargetUsedBytes: (targetId: StorageTargetId) => Promise<number>;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMsFn: () => Promise<number>;
  private readonly nowFn: () => number;

  constructor(options: MultiBucketObjectStorageOptions) {
    if (options.targets.length === 0) {
      throw new Error("MultiBucketObjectStorage requires at least one configured storage target");
    }
    const timeoutMs = options.timeoutMs ?? SERVER_GROUP.defaults.storageRequestTimeoutMs;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new RangeError("timeoutMs must be a positive finite number");
    }
    for (const binding of options.targets) {
      validateTargetBinding(binding);
      if (this.targets.has(binding.config.targetId)) {
        throw new Error(`Duplicate storage targetId: ${binding.config.targetId}`);
      }
      this.targets.set(binding.config.targetId, binding);
    }
    this.getTargetUsedBytes = options.getTargetUsedBytes;
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.timeoutMsFn = options.timeoutMsFn ?? (() => Promise.resolve(timeoutMs));
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  /**
   * Selects the highest-priority enabled target (lowest `priority` number) where
   * `usedBytes + incomingBytes <= softCapBytes`. Throws if no target has capacity.
   */
  async selectWritableTarget(incomingBytes: number): Promise<StorageTargetConfig> {
    if (!Number.isFinite(incomingBytes) || incomingBytes < 0) {
      throw new RangeError("incomingBytes must be a non-negative finite number");
    }
    const candidates = [...this.targets.values()]
      .filter((binding) => binding.config.enabled)
      .sort(
        (a, b) =>
          a.config.priority - b.config.priority ||
          a.config.targetId.localeCompare(b.config.targetId),
      );

    for (const candidate of candidates) {
      const usedBytes = await this.getTargetUsedBytes(candidate.config.targetId);
      if (usedBytes + incomingBytes <= candidate.config.softCapBytes) {
        return candidate.config;
      }
    }
    throw new Error(`No enabled writable storage target has capacity for ${incomingBytes} bytes`);
  }

  /**
   * Mints a short-lived SigV4 presigned `PUT` URL binding `content-length`,
   * `content-type`, and optional `if-none-match: *` for write-once uploads.
   */
  async createPresignedPut(request: PresignedPutRequest): Promise<PresignedPutResult> {
    validatePresignRequest(request);
    const binding = this.requireTarget(request.targetId);
    if (!binding.config.enabled) {
      throw new Error(`Storage target "${request.targetId}" is disabled`);
    }
    if (!binding.s3) {
      throw new Error(
        `Storage target "${request.targetId}" lacks S3 SigV4 credentials required for presigned PUT`,
      );
    }
    const safeKey = sanitizeObjectKey(request.key);
    const nowUtcMs = Math.trunc(this.nowFn());
    const uploadUrl = await createSigV4PresignedPut({
      config: binding.s3,
      key: safeKey,
      contentType: request.contentType,
      contentLength: request.maxBytes,
      expiresInSeconds: request.expiresInSeconds,
      ifNoneMatchStar: request.ifNoneMatchStar,
      nowUtcMs,
    });
    return {
      targetId: binding.config.targetId,
      key: safeKey,
      uploadUrl,
      expiresAtUtcMs: nowUtcMs + Math.trunc(request.expiresInSeconds * 1_000),
    };
  }

  /** Reads object metadata (`size`, `etag`, `contentType`) or `null` if absent. */
  async head(targetId: StorageTargetId, key: string): Promise<StoredObjectHead | null> {
    const safeKey = sanitizeObjectKey(key);
    const binding = this.requireTarget(targetId);
    if (binding.bucket) {
      const obj = await binding.bucket.head(safeKey);
      if (obj === null) {
        return null;
      }
      return {
        targetId,
        key: obj.key,
        bytes: obj.size,
        etag: obj.etag ?? null,
        contentType: obj.httpMetadata?.contentType ?? null,
      };
    }
    return this.s3Head(targetId, this.requireS3(binding), safeKey);
  }

  /** Reads an exact inclusive byte slice from `targetId`/`key` (throws if missing). */
  async readRange(targetId: StorageTargetId, key: string, range: ByteRange): Promise<Uint8Array> {
    const safeKey = sanitizeObjectKey(key);
    const { startByte, endByte, length } = validateByteRange(range);
    const binding = this.requireTarget(targetId);
    if (binding.bucket) {
      const obj = await binding.bucket.get(safeKey, {
        range: { offset: startByte, length },
      });
      if (obj === null) {
        throw new Error(`Object not found: ${targetId}/${safeKey}`);
      }
      return new Uint8Array(await obj.arrayBuffer());
    }
    return this.s3ReadRange(targetId, this.requireS3(binding), safeKey, startByte, endByte);
  }

  /** Deletes `key` from `targetId` idempotently. */
  async delete(targetId: StorageTargetId, key: string): Promise<void> {
    const safeKey = sanitizeObjectKey(key);
    const binding = this.requireTarget(targetId);
    if (binding.bucket) {
      await binding.bucket.delete(safeKey);
      return;
    }
    await this.s3Delete(this.requireS3(binding), safeKey);
  }

  /** Builds the public CDN URL for an existing object on `targetId`. */
  getPublicUrl(targetId: StorageTargetId, key: string): string {
    const safeKey = sanitizeObjectKey(key);
    const binding = this.requireTarget(targetId);
    const base = binding.config.publicBaseUrl.replace(/\/+$/, "");
    return `${base}/${encodeS3Path(safeKey)}`;
  }

  private requireTarget(targetId: StorageTargetId): StorageTargetBinding {
    const binding = this.targets.get(targetId);
    if (!binding) {
      throw new Error(`Unknown storage targetId: ${targetId}`);
    }
    return binding;
  }

  private requireS3(binding: StorageTargetBinding): S3SigV4Config {
    if (!binding.s3) {
      throw new Error(`Storage target "${binding.config.targetId}" has no S3 config`);
    }
    return binding.s3;
  }

  private async s3Head(targetId: StorageTargetId, s3: S3SigV4Config, key: string): Promise<StoredObjectHead | null> {
    const signed = await signSigV4HeaderRequest({ config: s3, method: "HEAD", key, nowUtcMs: this.nowFn() });
    const res = await this.fetchWithTimeout(signed.url, { method: "HEAD", headers: signed.headers });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`S3 HEAD failed (${res.status}) for ${targetId}/${key}`);
    const contentLength = Number(res.headers.get("content-length") ?? "0");
    return {
      targetId,
      key,
      bytes: Number.isFinite(contentLength) ? contentLength : 0,
      etag: res.headers.get("etag"),
      contentType: res.headers.get("content-type"),
    };
  }

  private async s3ReadRange(
    targetId: StorageTargetId, s3: S3SigV4Config, key: string, startByte: number, endByte: number,
  ): Promise<Uint8Array> {
    const expectedBytes = endByte - startByte + 1;
    const signed = await signSigV4HeaderRequest({
      config: s3, method: "GET", key, rangeHeader: `bytes=${startByte}-${endByte}`, nowUtcMs: this.nowFn(),
    });
    const res = await this.fetchWithTimeout(signed.url, { method: "GET", headers: signed.headers });
    const label = `${targetId}/${key}`;
    await assertValidRangeResponse(res, expectedBytes, label);
    return readBoundedResponseBytes(res, expectedBytes, label);
  }

  private async s3Delete(s3: S3SigV4Config, key: string): Promise<void> {
    const signed = await signSigV4HeaderRequest({ config: s3, method: "DELETE", key, nowUtcMs: this.nowFn() });
    const res = await this.fetchWithTimeout(signed.url, { method: "DELETE", headers: signed.headers });
    if (!res.ok && res.status !== 404) throw new Error(`S3 DELETE failed (${res.status}) for ${s3.bucketName}/${key}`);
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), await this.timeoutMsFn());
    try {
      return await this.fetchFn(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }
}
