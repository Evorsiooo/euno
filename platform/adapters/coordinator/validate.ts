import type { LeaseRequest, RateLimitRequest } from "../../contracts";

/** Checks a lease request and returns its lifetime in whole milliseconds (at least 1). */
export function validateLeaseRequest(request: LeaseRequest): number {
  if (request.channelId.trim().length === 0) {
    throw new Error("LeaseRequest.channelId must be a non-empty string");
  }
  if (request.holderId.trim().length === 0) {
    throw new Error("LeaseRequest.holderId must be a non-empty string");
  }
  if (!Number.isFinite(request.ttlSeconds) || request.ttlSeconds <= 0) {
    throw new RangeError("LeaseRequest.ttlSeconds must be a positive finite number");
  }
  return Math.max(1, Math.trunc(request.ttlSeconds * 1_000));
}

/** Checks a rate-limit request and returns its limit and window length in milliseconds. */
export function validateRateLimitRequest(request: RateLimitRequest): { maxRequests: number; windowMs: number } {
  if (request.key.trim().length === 0) {
    throw new RangeError("RateLimitRequest.key must be a non-empty string");
  }
  if (!Number.isInteger(request.maxRequests) || request.maxRequests < 1) {
    throw new RangeError("RateLimitRequest.maxRequests must be a positive finite integer");
  }
  if (!Number.isInteger(request.windowSeconds) || request.windowSeconds < 1) {
    throw new RangeError("RateLimitRequest.windowSeconds must be a positive finite integer");
  }
  return { maxRequests: request.maxRequests, windowMs: request.windowSeconds * 1_000 };
}

/** Checks the ids of a release call. */
export function assertLeaseIds(channelId: string, holderId?: string): void {
  if (channelId.trim().length === 0 || (holderId !== undefined && holderId.trim().length === 0)) {
    throw new Error("channelId and holderId must be non-empty strings");
  }
}
