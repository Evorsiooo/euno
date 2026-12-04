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

const MIN_SECRET_LENGTH = 32;
const DEFAULT_PBKDF2_ITERATIONS = 100_000;
const PBKDF2_SALT_BYTES = 16;
const PBKDF2_HASH_BYTES = 32;
const DEFAULT_CLOCK_SKEW_MS = 30_000;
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
}

/** Options configuring `WebCryptoAuthProvider`. */
export interface WebCryptoAuthProviderOptions {
  readonly session: SessionCookieConfig;
  readonly crossOriginSso?: CrossOriginSsoConfig;
  /** PBKDF2-SHA256 iterations (`1..100_000`; defaults to `100_000`, Cloudflare's WebCrypto ceiling). */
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
  const resolved = iterations ?? DEFAULT_PBKDF2_ITERATIONS;
  if (!Number.isInteger(resolved) || resolved < 1 || resolved > 100_000) {
    throw new AuthConfigError("pbkdf2Iterations must be an integer between 1 and 100000");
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
  private readonly pbkdf2Iterations: number;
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
    this.pbkdf2Iterations = validateIterations(options.pbkdf2Iterations);
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  /** Hashes a non-empty password using PBKDF2-SHA256 with a 16-byte CSPRNG salt. */
  async hashPassword(password: string): Promise<string> {
    if (typeof password !== "string" || password.length === 0) {
      throw new AuthConfigError("Password must be a non-empty string");
    }
    const salt = crypto.getRandomValues(new Uint8Array(PBKDF2_SALT_BYTES));
    const derived = await derivePbkdf2Bits(
      password,
      salt,
      this.pbkdf2Iterations,
      PBKDF2_HASH_BYTES,
    );
    return `${PASSWORD_HASH_PREFIX}$${this.pbkdf2Iterations}$${encodeBase64Url(salt)}$${encodeBase64Url(derived)}`;
  }

  /** Verifies `password` against a PBKDF2-SHA256 hash using constant-time byte comparison. */
  async verifyPassword(password: string, storedHash: string): Promise<boolean> {
    if (typeof password !== "string" || password.length === 0 || typeof storedHash !== "string") {
      return false;
    }
    const parsed = parsePbkdf2Hash(storedHash);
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
    const ttlSeconds = Math.trunc(this.sessionConfig.ttlSeconds);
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
      ? parseSessionPayload(rawPayload, this.nowFn(), DEFAULT_CLOCK_SKEW_MS)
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
    return payload ? parseSsoPayload(payload, this.ssoConfig, this.nowFn()) : null;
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
