import {
  channelScopeToWire,
  type AuthProvider,
  type AuthVerificationResult,
  type ChannelScope,
  type CrossOriginSsoClaim,
  type CrossOriginSsoConfig,
  type PasswordHasher,
  type SessionCookieConfig,
  type SignedSessionPayload,
  type UserRole,
} from "../../contracts";
import {
  constantTimeEqualBytes,
  decodeJsonBase64Url,
  derivePbkdf2Bits,
  encodeBase64Url,
  encodeStringBase64Url,
  importHmacKey,
  signHmacBase64Url,
  verifyHmacBase64Url,
} from "./cryptoHelpers";
import {
  extractCookieValue,
  parsePbkdf2Hash,
  parseSessionPayload,
  parseSsoPayload,
} from "./tokenParsers";
import { SECURITY_GROUP, SERVER_GROUP } from "../../settings";

const MIN_SECRET_LENGTH = 32;
const PBKDF2_SALT_BYTES = 16;
const PBKDF2_HASH_BYTES = 32;
const PASSWORD_HASH_PREFIX = "pbkdf2_sha256";

/** Thrown fail-fast at startup when auth secrets or cookie settings are missing or weak. */
export class AuthConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthConfigError";
  }
}

/** Input principal data required to mint a signed `HttpOnly` session cookie. */
export interface SessionCookieIssueInput {
  readonly userId: string;
  readonly role: UserRole;
  readonly channels: ChannelScope;
  /** Ends the session earlier than the configured lifetime, never later. */
  readonly maxTtlSeconds?: number;
}

/** The auth values an admin can change. Read on every call, so a saved change applies at once. */
export interface AuthTuning {
  /** Rounds used for new password hashes. */
  readonly pbkdf2Iterations: number;
  /** Most rounds an existing stored hash may have and still be accepted. */
  readonly pbkdf2MaxAcceptedIterations: number;
  /** Allowed clock difference for session and sign-in tokens. */
  readonly tokenClockSkewSeconds: number;
}

const DEFAULT_AUTH_TUNING: AuthTuning = {
  pbkdf2Iterations: SECURITY_GROUP.defaults.pbkdf2Iterations,
  pbkdf2MaxAcceptedIterations: SECURITY_GROUP.defaults.pbkdf2MaxAcceptedIterations,
  tokenClockSkewSeconds: SERVER_GROUP.defaults.tokenClockSkewSeconds,
};

/** Options configuring `WebCryptoAuthProvider`. */
export interface WebCryptoAuthProviderOptions {
  /** Admin settings source. Without it the seed defaults (or `pbkdf2Iterations`) apply. */
  readonly tuning?: () => Promise<AuthTuning>;
  /**
   * The host's own ceiling on PBKDF2 rounds (Cloudflare Workers allow at most 100,000). The rounds
   * used for hashing and accepted when checking never go above it, whatever the admin saved.
   */
  readonly pbkdf2IterationsCeiling?: number;
  readonly session: SessionCookieConfig;
  readonly crossOriginSso?: CrossOriginSsoConfig;
  /** Fixed PBKDF2-SHA256 rounds when no `tuning` is given (default: the seed default). */
  readonly pbkdf2Iterations?: number;
  /** Optional clock source in UTC milliseconds for deterministic testing. */
  readonly nowFn?: () => number;
}

function assertStrongSecret(secret: string | undefined, label: string): void {
  if (typeof secret !== "string" || secret.trim().length < MIN_SECRET_LENGTH) {
    throw new AuthConfigError(
      `${label} must be configured with at least ${MIN_SECRET_LENGTH} non-whitespace characters`,
    );
  }
}

function validateSessionConfig(config: SessionCookieConfig): void {
  assertStrongSecret(config.sessionSecret, "sessionSecret");
  if (config.cookieName.trim().length === 0) {
    throw new AuthConfigError("session.cookieName must be a non-empty string");
  }
  if (!Number.isFinite(config.ttlSeconds) || config.ttlSeconds <= 0) {
    throw new AuthConfigError("session.ttlSeconds must be a positive finite number");
  }
  if (!config.path.startsWith("/")) {
    throw new AuthConfigError("session.path must start with '/'");
  }
}

function validateSsoConfig(config: CrossOriginSsoConfig): void {
  assertStrongSecret(config.secret, "crossOriginSsoSecret");
  if (config.issuer.trim().length === 0 || config.audience.trim().length === 0) {
    throw new AuthConfigError("crossOriginSso issuer and audience must be non-empty strings");
  }
  if (
    config.clockSkewSeconds !== undefined &&
    (!Number.isFinite(config.clockSkewSeconds) || config.clockSkewSeconds < 0)
  ) {
    throw new AuthConfigError("crossOriginSso.clockSkewSeconds must be a non-negative number");
  }
}

function validateIterations(iterations: number | undefined): number {
  const resolved = iterations ?? DEFAULT_AUTH_TUNING.pbkdf2Iterations;
  if (!Number.isInteger(resolved) || resolved < 1) {
    throw new AuthConfigError("pbkdf2Iterations must be a whole number of at least 1");
  }
  return resolved;
}

/**
 * WebCrypto-backed `AuthProvider` and `PasswordHasher` (ADR 0004).
 *
 * Uses PBKDF2-SHA256 for passwords, HMAC-SHA256 signed `HttpOnly` session cookies,
 * and HS256 JWT verification for optional cross-origin SSO handoffs without
 * vendor SDK dependencies or fallback secrets.
 */
export class WebCryptoAuthProvider implements AuthProvider, PasswordHasher {
  private readonly sessionConfig: SessionCookieConfig;
  private readonly ssoConfig: CrossOriginSsoConfig | null;
  private readonly tuning: () => Promise<AuthTuning>;
  private readonly iterationsCeiling: number;
  private readonly nowFn: () => number;
  private sessionKeyPromise: Promise<CryptoKey> | null = null;
  private ssoKeyPromise: Promise<CryptoKey> | null = null;

  constructor(options: WebCryptoAuthProviderOptions) {
    validateSessionConfig(options.session);
    if (options.crossOriginSso !== undefined) {
      validateSsoConfig(options.crossOriginSso);
    }
    this.sessionConfig = { ...options.session };
    this.ssoConfig = options.crossOriginSso ? { ...options.crossOriginSso } : null;
    const fixedIterations = validateIterations(options.pbkdf2Iterations);
    this.iterationsCeiling = options.pbkdf2IterationsCeiling ?? Number.MAX_SAFE_INTEGER;
    this.tuning =
      options.tuning ??
      (() =>
        Promise.resolve({
          ...DEFAULT_AUTH_TUNING,
          pbkdf2Iterations: fixedIterations,
          pbkdf2MaxAcceptedIterations: Math.max(fixedIterations, DEFAULT_AUTH_TUNING.pbkdf2MaxAcceptedIterations),
        }));
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  /** Hashes a non-empty password using PBKDF2-SHA256 with a 16-byte CSPRNG salt. */
  async hashPassword(password: string): Promise<string> {
    if (typeof password !== "string" || password.length === 0) {
      throw new AuthConfigError("Password must be a non-empty string");
    }
    const salt = crypto.getRandomValues(new Uint8Array(PBKDF2_SALT_BYTES));
    const iterations = Math.min((await this.tuning()).pbkdf2Iterations, this.iterationsCeiling);
    const derived = await derivePbkdf2Bits(password, salt, iterations, PBKDF2_HASH_BYTES);
    return `${PASSWORD_HASH_PREFIX}$${iterations}$${encodeBase64Url(salt)}$${encodeBase64Url(derived)}`;
  }

  /** Verifies `password` against a PBKDF2-SHA256 hash using constant-time byte comparison. */
  async verifyPassword(password: string, storedHash: string): Promise<boolean> {
    if (typeof password !== "string" || password.length === 0 || typeof storedHash !== "string") {
      return false;
    }
    const parsed = parsePbkdf2Hash(
      storedHash,
      Math.min((await this.tuning()).pbkdf2MaxAcceptedIterations, this.iterationsCeiling),
    );
    if (parsed === null) {
      return false;
    }
    const actual = await derivePbkdf2Bits(
      password,
      parsed.salt,
      parsed.iterations,
      parsed.expected.length,
    );
    return constantTimeEqualBytes(actual, parsed.expected);
  }

  /** Mints a signed `HttpOnly` `Set-Cookie` header value for the authenticated principal. */
  async issueSessionCookie(input: SessionCookieIssueInput, nowUtcMs?: number): Promise<string> {
    if (input.userId.trim().length === 0) {
      throw new AuthConfigError("userId must be non-empty when issuing a session cookie");
    }
    const issuedAt = Math.trunc(nowUtcMs ?? this.nowFn());
    const ttlSeconds = Math.trunc(Math.max(0, Math.min(this.sessionConfig.ttlSeconds, input.maxTtlSeconds ?? Infinity)));
    const payload: SignedSessionPayload = {
      sub: input.userId,
      role: input.role,
      channels: channelScopeToWire(input.channels),
      issuedAtUtcMs: issuedAt,
      expiresAtUtcMs: issuedAt + ttlSeconds * 1_000,
      jti: crypto.randomUUID(),
    };
    const payloadB64 = encodeStringBase64Url(JSON.stringify(payload));
    const key = await this.getSessionKey();
    const sigB64 = await signHmacBase64Url(key, payloadB64);
    return this.formatCookieHeader(`${payloadB64}.${sigB64}`, ttlSeconds);
  }

  /** Returns an expired `Set-Cookie` header clearing the station session cookie. */
  clearSessionCookie(): string {
    return this.formatCookieHeader("", 0, true);
  }

  /** Verifies the incoming request's signed session cookie, failing closed on any anomaly. */
  async verifyRequest(request: Request): Promise<AuthVerificationResult> {
    const token = extractCookieValue(
      request.headers.get("cookie"),
      this.sessionConfig.cookieName,
    );
    if (token === null) {
      return { authenticated: false, principal: null };
    }
    const dotIndex = token.indexOf(".");
    if (dotIndex <= 0 || token.indexOf(".", dotIndex + 1) !== -1) {
      return { authenticated: false, principal: null };
    }
    const payloadB64 = token.slice(0, dotIndex);
    const sigB64 = token.slice(dotIndex + 1);
    const validSig = await verifyHmacBase64Url(await this.getSessionKey(), payloadB64, sigB64);
    if (!validSig) {
      return { authenticated: false, principal: null };
    }
    const rawPayload = decodeJsonBase64Url(payloadB64);
    const principal = rawPayload
      ? parseSessionPayload(rawPayload, this.nowFn(), (await this.tuning()).tokenClockSkewSeconds * 1_000)
      : null;
    return principal === null
      ? { authenticated: false, principal: null }
      : { authenticated: true, principal };
  }

  /** Verifies an HS256 cross-origin JWT/SSO token against configured issuer, audience, and claims. */
  async verifyCrossOriginToken(token: string): Promise<CrossOriginSsoClaim | null> {
    if (this.ssoConfig === null || typeof token !== "string") {
      return null;
    }
    const parts = token.split(".");
    const [headerB64, payloadB64, sigB64] = parts;
    if (parts.length !== 3 || !headerB64 || !payloadB64 || !sigB64) {
      return null;
    }
    const header = decodeJsonBase64Url(headerB64);
    if (header === null || header.alg !== "HS256") {
      return null;
    }
    const key = await this.getSsoKey(this.ssoConfig.secret);
    const validSig = await verifyHmacBase64Url(key, `${headerB64}.${payloadB64}`, sigB64);
    if (!validSig) {
      return null;
    }
    const payload = decodeJsonBase64Url(payloadB64);
    return payload
      ? parseSsoPayload(payload, this.ssoConfig, this.nowFn(), (await this.tuning()).tokenClockSkewSeconds)
      : null;
  }

  private getSessionKey(): Promise<CryptoKey> {
    if (this.sessionKeyPromise === null) {
      this.sessionKeyPromise = importHmacKey(this.sessionConfig.sessionSecret);
    }
    return this.sessionKeyPromise;
  }

  private getSsoKey(secret: string): Promise<CryptoKey> {
    if (this.ssoKeyPromise === null) {
      this.ssoKeyPromise = importHmacKey(secret);
    }
    return this.ssoKeyPromise;
  }

  private formatCookieHeader(value: string, maxAgeSeconds: number, expired = false): string {
    const attrs = [
      `${this.sessionConfig.cookieName}=${value}`,
      `Path=${this.sessionConfig.path}`,
      `Max-Age=${maxAgeSeconds}`,
      "HttpOnly",
      `SameSite=${this.sessionConfig.sameSite}`,
    ];
    if (expired) {
      attrs.push("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
    }
    if (this.sessionConfig.secure) {
      attrs.push("Secure");
    }
    if (this.sessionConfig.domain) {
      attrs.push(`Domain=${this.sessionConfig.domain}`);
    }
    return attrs.join("; ");
  }
}
