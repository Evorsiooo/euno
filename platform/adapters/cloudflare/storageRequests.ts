import type { ByteRange, PresignedPutRequest } from "../../contracts";

/** The longest a SigV4 link can last. */
const MAX_SIGV4_EXPIRES_SECONDS = 604_800;

export function validateByteRange(range: ByteRange): { startByte: number; endByte: number; length: number } {
  if (!Number.isInteger(range.startByte) || !Number.isInteger(range.endByte) || range.startByte < 0 || range.endByte < range.startByte) {
    throw new RangeError("ByteRange must satisfy 0 <= startByte <= endByte with integer bounds");
  }
  return { startByte: range.startByte, endByte: range.endByte, length: range.endByte - range.startByte + 1 };
}

export function validatePresignRequest(request: PresignedPutRequest): void {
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
