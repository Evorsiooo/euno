/**
 * Authentication and cross-origin role sync contract (ADR 0003, ADR 0004).
 *
 * Zero coupling to external brand/platform identity schemas; supports built-in
 * station sessions alongside OIDC or signed cross-origin JWT handoffs.
 */

export type UserRole = "admin" | "dj" | "listener";

/** Verified caller identity attached to authenticated Worker route contexts. */
export interface SessionPrincipal {
  readonly userId: string;
  readonly role: UserRole;
  readonly allowedChannelIds: readonly string[];
  readonly issuedAtUtcMs: number;
  readonly expiresAtUtcMs: number;
}

/** Result of inspecting an incoming HTTP request for session credentials. */
export interface AuthVerificationResult {
  readonly authenticated: boolean;
  readonly principal: SessionPrincipal | null;
}

/** Verified external SSO identity mapped into euno channel roles. */
export interface CrossOriginSsoClaim {
  readonly externalSubject: string;
  readonly role: UserRole;
  readonly allowedChannelIds: readonly string[];
  readonly issuedAtUtcMs: number;
  readonly expiresAtUtcMs: number;
}

/** Password hashing and constant-time verification contract. */
export interface PasswordHasher {
  hashPassword(password: string): Promise<string>;
  verifyPassword(password: string, storedHash: string): Promise<boolean>;
}

/**
 * Configuration for minting and validating signed `HttpOnly` session cookies.
 * `sessionSecret` must be at least 32 characters and never hardcoded.
 */
export interface SessionCookieConfig {
  readonly cookieName: string;
  readonly sessionSecret: string;
  /** Cookie lifetime in seconds. */
  readonly ttlSeconds: number;
  readonly secure: boolean;
  readonly sameSite: "Lax" | "Strict" | "None";
  readonly path: string;
  readonly domain?: string;
}

/**
 * Configuration for HS256 cross-origin signed JWT/SSO verification.
 * `secret` must be at least 32 characters and never hardcoded.
 */
export interface CrossOriginSsoConfig {
  readonly secret: string;
  readonly issuer: string;
  readonly audience: string;
  /** Allowed clock skew in seconds when validating `iat`, `nbf`, and `exp`. */
  readonly clockSkewSeconds?: number;
}

/** Claims serialized inside signed `HttpOnly` station session cookies (timestamps in UTC ms). */
export interface SignedSessionPayload {
  readonly sub: string;
  readonly role: UserRole;
  readonly allowedChannelIds: readonly string[];
  readonly issuedAtUtcMs: number;
  readonly expiresAtUtcMs: number;
  readonly jti: string;
}

/** Request authenticator and optional cross-origin SSO verifier. */
export interface AuthProvider {
  verifyRequest(request: Request): Promise<AuthVerificationResult>;
  verifyCrossOriginToken?(token: string): Promise<CrossOriginSsoClaim | null>;
}
