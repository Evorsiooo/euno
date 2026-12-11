import {
  isUserRole,
  makePrincipal,
  parseChannelScope,
  type CrossOriginSsoClaim,
  type CrossOriginSsoConfig,
  type SessionPrincipal,
} from "../../contracts";
import { decodeBase64Url } from "./cryptoHelpers";

const PASSWORD_HASH_PREFIX = "pbkdf2_sha256";

/** Parsed PBKDF2-SHA256 hash components. */
export interface ParsedPbkdf2Hash {
  readonly iterations: number;
  readonly salt: Uint8Array;
  readonly expected: Uint8Array;
}

/** Extracts a named cookie value from an HTTP `Cookie` header string. */
export function extractCookieValue(cookieHeader: string | null, cookieName: string): string | null {
  if (!cookieHeader) {
    return null;
  }
  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    if (part.slice(0, eqIndex).trim() === cookieName) {
      return part.slice(eqIndex + 1).trim();
    }
  }
  return null;
}

/** Parses and validates a stored `pbkdf2_sha256$<iter>$<salt>$<hash>` string. */
export function parsePbkdf2Hash(storedHash: string, maxIterations: number): ParsedPbkdf2Hash | null {
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== PASSWORD_HASH_PREFIX) {
    return null;
  }
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > maxIterations) {
    return null;
  }
  const salt = decodeBase64Url(parts[2] ?? "");
  const expected = decodeBase64Url(parts[3] ?? "");
  if (salt === null || salt.length === 0 || expected === null || expected.length === 0) {
    return null;
  }
  return { iterations, salt, expected };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/** Validates decoded session cookie payload fields and enforces UTC expiry/skew bounds. */
export function parseSessionPayload(
  raw: Record<string, unknown>,
  nowUtcMs: number,
  clockSkewMs: number,
): SessionPrincipal | null {
  const { sub, role, channels: rawChannels, issuedAtUtcMs, expiresAtUtcMs, jti } = raw;
  const channels = parseChannelScope(rawChannels);
  if (
    !isNonEmptyString(sub) ||
    !isUserRole(role) ||
    channels === null ||
    !isNonEmptyString(jti) ||
    !isFiniteNumber(issuedAtUtcMs) ||
    !isFiniteNumber(expiresAtUtcMs)
  ) {
    return null;
  }
  if (expiresAtUtcMs <= nowUtcMs || issuedAtUtcMs > nowUtcMs + clockSkewMs) {
    return null;
  }
  return makePrincipal({ userId: sub, role, channels, issuedAtUtcMs, expiresAtUtcMs });
}

function matchesAudience(audClaim: unknown, expectedAudience: string): boolean {
  if (typeof audClaim === "string") {
    return audClaim === expectedAudience;
  }
  if (Array.isArray(audClaim)) {
    return audClaim.some((entry) => entry === expectedAudience);
  }
  return false;
}

function isWithinSsoTimeWindow(
  exp: number,
  iat: number,
  nbf: unknown,
  nowUtcMs: number,
  skewSeconds: number,
): boolean {
  const nowSeconds = nowUtcMs / 1_000;
  if (exp <= iat || exp <= nowSeconds - skewSeconds || iat > nowSeconds + skewSeconds) {
    return false;
  }
  if (nbf === undefined) {
    return true;
  }
  return isFiniteNumber(nbf) && nbf <= nowSeconds + skewSeconds;
}

/** Validates decoded HS256 JWT/SSO claims against expected issuer, audience, and clock window. */
export function parseSsoPayload(
  raw: Record<string, unknown>,
  config: CrossOriginSsoConfig,
  nowUtcMs: number,
  /** Clock difference allowed when the SSO config sets none (the `server` setting). */
  defaultSkewSeconds: number,
): CrossOriginSsoClaim | null {
  const { iss, aud, sub, role, channels: rawChannels, exp, iat, nbf } = raw;
  const channels = parseChannelScope(rawChannels);
  if (
    iss !== config.issuer ||
    !matchesAudience(aud, config.audience) ||
    !isNonEmptyString(sub) ||
    !isUserRole(role) ||
    channels === null ||
    !isFiniteNumber(exp) ||
    !isFiniteNumber(iat)
  ) {
    return null;
  }
  const skewSeconds = config.clockSkewSeconds ?? defaultSkewSeconds;
  if (!isWithinSsoTimeWindow(exp, iat, nbf, nowUtcMs, skewSeconds)) {
    return null;
  }
  return {
    externalSubject: sub,
    role,
    channels,
    issuedAtUtcMs: Math.trunc(iat * 1_000),
    expiresAtUtcMs: Math.trunc(exp * 1_000),
  };
}
