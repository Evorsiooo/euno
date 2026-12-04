/**
 * Authentication and cross-origin role sync contract (ADR 0003, ADR 0004).
 *
 * Zero coupling to external brand/platform identity schemas; supports built-in
 * station sessions alongside OIDC or signed cross-origin JWT handoffs.
 */

export type UserRole = "admin" | "dj" | "listener";

/**
 * Partitioned permission scopes (ADR 0004, decision 4). A role is a named set of
 * these; routes check the permission they need, never the role name.
 */
export type Permission =
  | "radio:read"
  | "library:write"
  | "schedule:write"
  | "studio:control"
  | "admin:danger";

/** Which channels a permission applies to: every channel, or an explicit list. No magic `"*"` value. */
export type ChannelScope =
  | { readonly kind: "all" }
  | { readonly kind: "channels"; readonly channelIds: readonly string[] };

/** Stored and signed form of a scope: the string `"all"`, or a list of channel ids. */
export type ChannelScopeWire = "all" | readonly string[];

/** Verified caller identity attached to authenticated Worker route contexts. */
export interface SessionPrincipal {
  readonly userId: string;
  readonly role: UserRole;
  /** Always the role's permission set; never taken from a cookie or token. */
  readonly permissions: readonly Permission[];
  readonly channels: ChannelScope;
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
  readonly channels: ChannelScope;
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
  readonly channels: ChannelScopeWire;
  readonly issuedAtUtcMs: number;
  readonly expiresAtUtcMs: number;
  readonly jti: string;
}

/** Request authenticator and optional cross-origin SSO verifier. */
export interface AuthProvider {
  verifyRequest(request: Request): Promise<AuthVerificationResult>;
  verifyCrossOriginToken?(token: string): Promise<CrossOriginSsoClaim | null>;
}

/** A stored station account. There is no email: sign-in is username and password only (ADR 0004). */
export interface UserRecord {
  readonly id: string;
  readonly username: string;
  readonly passwordHash: string;
  readonly role: UserRole;
  readonly channels: ChannelScope;
  readonly createdAtUtcMs: number;
  readonly updatedAtUtcMs: number;
}

/** Fields needed to create an account. The caller hashes the password first. */
export type NewUser = Pick<UserRecord, "id" | "username" | "passwordHash" | "role" | "channels">;

/** Account storage contract. Implemented over the app's own database. */
export interface UserStore {
  findById(id: string): Promise<UserRecord | null>;
  findByUsername(username: string): Promise<UserRecord | null>;
  /** `"username_taken"` when the username (exact match) already exists; nothing is written then. */
  create(user: NewUser): Promise<"created" | "username_taken">;
}
