/**
 * Authentication and cross-origin role sync contract (ADR 0003, ADR 0004).
 *
 * Zero coupling to external brand/platform identity schemas; supports built-in
 * station sessions alongside OIDC or signed cross-origin JWT handoffs.
 */

export type UserRole = "admin" | "manager" | "dj" | "listener";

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

/** Who an external sign-in provider says is signing in, with the role this station gives them. */
export interface ExternalIdentity {
  /** The provider's own stable id for the person. */
  readonly subject: string;
  readonly role: UserRole;
}

/**
 * An outside provider a person signs in at (ADR 0004 decision 4): send them there, then turn the code they come back with
 * into an identity. Both answer null when the provider cannot be used; the detail goes to the log only.
 */
export interface ExternalSignInProvider {
  /** What the sign-in button calls the provider. */
  readonly label: string;
  begin(request: { readonly redirectUri: string; readonly state: string; readonly codeChallenge: string }): Promise<string | null>;
  finish(request: { readonly redirectUri: string; readonly code: string; readonly codeVerifier: string }): Promise<ExternalIdentity | null>;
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
  /**
   * Creates the account only if no admin exists yet, in one conditional write (two requests at
   * once create at most one). `"admin_exists"` when an admin is already there; nothing is written then.
   */
  createFirstAdmin(user: NewUser): Promise<"created" | "admin_exists" | "username_taken">;
  /** True when at least one admin account exists. */
  hasAdmin(): Promise<boolean>;
  /** Replaces the stored password hash. False when the account no longer exists. */
  updatePasswordHash(id: string, passwordHash: string): Promise<boolean>;
  /** Gives the account another sign-in name. `"username_taken"` when another account has it; nothing is written then. */
  updateUsername(id: string, username: string): Promise<"changed" | "username_taken" | "not_found">;
  /** Accounts in username order, one page. `afterUsername` continues after that name; `limit` is the page size. */
  list(query: UserListQuery): Promise<readonly UserRecord[]>;
  /**
   * Sets the role in one conditional write that never leaves the station without an admin: demoting the only
   * admin changes nothing and answers `"last_admin"`. `"not_found"` when the account is gone.
   */
  changeRole(id: string, role: UserRole): Promise<"changed" | "last_admin" | "not_found">;
  /** Deletes the account (its reset code goes with it), refusing to delete the only admin, in one conditional write. */
  deleteById(id: string): Promise<"deleted" | "last_admin" | "not_found">;
}

export interface UserListQuery {
  readonly role?: UserRole;
  readonly afterUsername?: string;
  readonly limit: number;
}

/**
 * One-time account recovery codes (ADR 0004: no email). Only a hash of the code is stored.
 * An account has at most one live code: issuing a new one replaces the old.
 */
export interface ResetCodeStore {
  /** Stores `codeHash` for `userId`, replacing any earlier code of that account. */
  issue(userId: string, codeHash: string, expiresAtUtcMs: number): Promise<void>;
  /**
   * Uses the code: removes it and returns its account id, or null when it is unknown, expired or
   * already used. One conditional delete, so two requests with the same code cannot both succeed.
   */
  redeem(codeHash: string, nowUtcMs: number): Promise<string | null>;
}

export type SignInResult = { readonly ok: true; readonly user: UserRecord } | { readonly ok: false };
export type SetupResult =
  | { readonly ok: true; readonly user: UserRecord }
  | { readonly ok: false; readonly reason: "invalid_input" | "refused" };
export type IssueResetCodeResult =
  | { readonly ok: true; readonly code: string; readonly expiresAtUtcMs: number }
  | { readonly ok: false };
export type RedeemResetCodeResult = "done" | "invalid_input" | "invalid_code";

/** What the account routes need: sign-in, first-admin setup, recovery codes and the account re-check (ADR 0004). */
export interface AccountOperations {
  signIn(username: string, password: string): Promise<SignInResult>;
  setupFirstAdmin(setupCode: string, username: string, password: string): Promise<SetupResult>;
  issueResetCode(username: string): Promise<IssueResetCodeResult>;
  redeemResetCode(code: string, newPassword: string): Promise<RedeemResetCodeResult>;
  recheck(principal: SessionPrincipal): Promise<SessionPrincipal | null>;
  /** Asked again before a change that decides who gets in. False for a sign-in from outside, which has no password here. */
  confirmPassword(userId: string, password: string): Promise<boolean>;
  /** A signed-in person changes their own password. `refused` covers a wrong current password and an account that is gone, with no way to tell them apart. */
  changePassword(userId: string, currentPassword: string, newPassword: string): Promise<ChangePasswordResult>;
  /** A signed-in person changes their own sign-in name, proving it with their password. `refused` as for `changePassword`. */
  changeUsername(userId: string, currentPassword: string, username: string): Promise<"done" | "refused" | "invalid_input" | "username_taken">;
  /** The name and role to show for a signed-in person, or null when the account is gone. */
  describeAccount(userId: string): Promise<{ readonly username: string; readonly role: UserRole } | null>;
  /** Admin: one page of accounts in username order, optionally one role. `next` is where the next page starts, or null at the end. */
  listUsers(actorId: string, query: { readonly role?: UserRole; readonly afterUsername?: string }): Promise<UserListPage>;
  /** Admin: creates a DJ, listener or admin account. */
  createUser(username: string, password: string, role: UserRole): Promise<CreateUserResult>;
  /** Admin: changes another person's role. Never the actor's own, and never leaves the station without an admin. */
  changeUserRole(actorId: string, username: string, role: UserRole): Promise<UserChangeResult>;
  /** Admin: deletes another person's account. Never the actor's own, and never the only admin. */
  deleteUser(actorId: string, username: string): Promise<UserChangeResult>;
  /** The length rules a new username or password must meet (the admin's `accounts` settings). Not secret. */
  rules(): Promise<AccountRules>;
}

export interface UserListPage {
  readonly users: readonly { readonly id: string; readonly username: string; readonly role: UserRole; readonly createdAtUtcMs: number; readonly you: boolean }[];
  readonly next: string | null;
}

export type CreateUserResult = "created" | "invalid_input" | "username_taken";
export type UserChangeResult = "done" | "not_found" | "last_admin" | "self";

export type ChangePasswordResult = "done" | "invalid_input" | "refused";

/** What a person typing a username or password may be told up front. */
export interface AccountRules {
  readonly usernameMinLength: number;
  readonly usernameMaxLength: number;
  readonly passwordMinLength: number;
  readonly passwordMaxLength: number;
}

/** The form in which a username is stored and compared: no outer spaces, lower case. */
export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}
