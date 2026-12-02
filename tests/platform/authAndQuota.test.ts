import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { AuthConfigError, WebCryptoAuthProvider } from "../../platform/adapters/auth/WebCryptoAuthProvider";
import {
  RealtimeVoiceTransport,
  VoiceTransportError,
} from "../../platform/adapters/cloudflare/RealtimeVoiceTransport";
import { TurnstileBotGuard } from "../../platform/adapters/cloudflare/TurnstileBotGuard";
import { LocalDatabase } from "../../platform/adapters/local/LocalDatabase";
import { DEFAULT_QUOTA_THRESHOLDS, QuotaCircuitBreaker } from "../../platform/adapters/quota/QuotaCircuitBreaker";
import type { QuotaLimits, QuotaUsageSnapshot } from "../../platform/contracts";

const SESSION_SECRET = "euno-test-session-secret-0123456789abcdef";
const SSO_SECRET = "euno-test-sso-secret-0123456789abcdef0123";

function encodeB64Url(input: string | Uint8Array): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function mintHs256Jwt(
  payload: Record<string, unknown>,
  secret: string,
  header: Record<string, unknown> = { alg: "HS256", typ: "JWT" },
): Promise<string> {
  const enc = new TextEncoder();
  const signingInput = `${encodeB64Url(JSON.stringify(header))}.${encodeB64Url(JSON.stringify(payload))}`;
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(signingInput));
  return `${signingInput}.${encodeB64Url(new Uint8Array(sig))}`;
}

function makeAuthProvider(nowFn: () => number, withSso = true): WebCryptoAuthProvider {
  return new WebCryptoAuthProvider({
    session: {
      cookieName: "euno_session",
      sessionSecret: SESSION_SECRET,
      ttlSeconds: 300,
      secure: true,
      sameSite: "Lax",
      path: "/",
      domain: "radio.example.com",
    },
    crossOriginSso: withSso
      ? { secret: SSO_SECRET, issuer: "https://hub.example.com", audience: "euno-radio", clockSkewSeconds: 30 }
      : undefined,
    pbkdf2Iterations: 1_000,
    nowFn,
  });
}

function createAbortAwareHangingFetch(): typeof fetch {
  return (_input, init) =>
    new Promise((_resolve, reject) => {
      const signal = init?.signal;
      if (signal?.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    });
}

describe("WebCryptoAuthProvider", () => {
  it("fails fast with AuthConfigError on missing, empty, or weak secrets and invalid config", () => {
    const baseSession = {
      cookieName: "euno_session",
      sessionSecret: SESSION_SECRET,
      ttlSeconds: 60,
      secure: true,
      sameSite: "Lax" as const,
      path: "/",
    };
    for (const badSecret of ["", "   ", "short-secret-under-32-chars", " ".repeat(40)]) {
      expect(() => new WebCryptoAuthProvider({ session: { ...baseSession, sessionSecret: badSecret } })).toThrow(AuthConfigError);
      expect(
        () => new WebCryptoAuthProvider({ session: baseSession, crossOriginSso: { secret: badSecret, issuer: "i", audience: "a" } }),
      ).toThrow(AuthConfigError);
    }
    expect(() => new WebCryptoAuthProvider({ session: { ...baseSession, path: "bad" } })).toThrow(AuthConfigError);
    expect(() => new WebCryptoAuthProvider({ session: baseSession, pbkdf2Iterations: 100_001 })).toThrow(AuthConfigError);
  });

  it("hashes and verifies passwords via PBKDF2-SHA256 and rejects malformed hashes", async () => {
    const provider = makeAuthProvider(() => 1_700_000_000_000);
    const defaultProvider = new WebCryptoAuthProvider({
      session: { cookieName: "s", sessionSecret: SESSION_SECRET, ttlSeconds: 60, secure: false, sameSite: "Strict", path: "/" },
    });

    const hashA = await provider.hashPassword("correct-horse-battery");
    const hashB = await provider.hashPassword("correct-horse-battery");
    expect(hashA).not.toBe(hashB);
    expect(await provider.verifyPassword("correct-horse-battery", hashA)).toBe(true);
    expect(await provider.verifyPassword("wrong-password", hashA)).toBe(false);
    expect(await provider.verifyPassword("", hashA)).toBe(false);
    await expect(provider.hashPassword("")).rejects.toThrow(AuthConfigError);

    const defaultHash = await defaultProvider.hashPassword("pw-100k");
    expect(defaultHash.startsWith("pbkdf2_sha256$100000$")).toBe(true);
    expect(await defaultProvider.verifyPassword("pw-100k", defaultHash)).toBe(true);

    for (const bad of ["bad", "argon2id$1$a$b", "pbkdf2_sha256$0$a$b", "pbkdf2_sha256$100001$a$b", "pbkdf2_sha256$1000$*$b", "pbkdf2_sha256$1000$$b"]) {
      expect(await provider.verifyPassword("correct-horse-battery", bad)).toBe(false);
    }
  });

  it("issues signed HttpOnly cookies and enforces signature, expiry, and secret checks", async () => {
    let now = 1_700_000_000_000;
    const provider = makeAuthProvider(() => now);
    const setCookie = await provider.issueSessionCookie({ userId: "dj-42", role: "dj", allowedChannelIds: ["main", "chill"] });
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("Domain=radio.example.com");

    const cookiePair = setCookie.split(";")[0] ?? "";
    expect(
      await provider.verifyRequest(new Request("https://radio.example.com/api/ping", { headers: { cookie: `other=1; ${cookiePair}` } })),
    ).toEqual({
      authenticated: true,
      principal: { userId: "dj-42", role: "dj", allowedChannelIds: ["main", "chill"], issuedAtUtcMs: 1_700_000_000_000, expiresAtUtcMs: 1_700_000_300_000 },
    });

    expect(await provider.verifyRequest(new Request("https://radio.example.com"))).toEqual({ authenticated: false, principal: null });
    const tampered = `${cookiePair.slice(0, -4)}AAAA`;
    expect(await provider.verifyRequest(new Request("https://radio.example.com", { headers: { cookie: tampered } }))).toEqual({
      authenticated: false,
      principal: null,
    });

    const otherProvider = new WebCryptoAuthProvider({
      session: { cookieName: "euno_session", sessionSecret: "another-distinct-secret-0123456789abcdef", ttlSeconds: 300, secure: true, sameSite: "Lax", path: "/" },
      nowFn: () => now,
    });
    expect(await otherProvider.verifyRequest(new Request("https://radio.example.com", { headers: { cookie: cookiePair } }))).toEqual({
      authenticated: false,
      principal: null,
    });

    now += 300_000;
    expect(await provider.verifyRequest(new Request("https://radio.example.com", { headers: { cookie: cookiePair } }))).toEqual({
      authenticated: false,
      principal: null,
    });
    expect(provider.clearSessionCookie()).toContain("Max-Age=0");
  });

  it("verifies HS256 cross-origin JWTs and rejects expired, tampered, wrong-issuer, and bad-claim tokens", async () => {
    const nowMs = 1_700_000_000_000;
    const nowSec = Math.trunc(nowMs / 1_000);
    const provider = makeAuthProvider(() => nowMs);
    const validClaims = {
      iss: "https://hub.example.com",
      aud: ["other", "euno-radio"],
      sub: "ext-user-7",
      role: "admin",
      allowedChannelIds: ["main"],
      iat: nowSec - 10,
      nbf: nowSec - 5,
      exp: nowSec + 120,
    };

    const validJwt = await mintHs256Jwt(validClaims, SSO_SECRET);
    expect(await provider.verifyCrossOriginToken(validJwt)).toEqual({
      externalSubject: "ext-user-7",
      role: "admin",
      allowedChannelIds: ["main"],
      issuedAtUtcMs: (nowSec - 10) * 1_000,
      expiresAtUtcMs: (nowSec + 120) * 1_000,
    });

    const badCases = [
      await mintHs256Jwt(validClaims, "wrong-sso-signing-secret-0123456789abcdef"),
      await mintHs256Jwt({ ...validClaims, exp: nowSec - 31 }, SSO_SECRET),
      await mintHs256Jwt({ ...validClaims, iss: "https://evil.example.com" }, SSO_SECRET),
      await mintHs256Jwt({ ...validClaims, aud: "wrong-audience" }, SSO_SECRET),
      await mintHs256Jwt({ ...validClaims, role: "superadmin" }, SSO_SECRET),
      await mintHs256Jwt({ ...validClaims, allowedChannelIds: [""] }, SSO_SECRET),
      await mintHs256Jwt(validClaims, SSO_SECRET, { alg: "none", typ: "JWT" }),
      "malformed.token",
    ];
    for (const token of badCases) expect(await provider.verifyCrossOriginToken(token)).toBeNull();
    expect(await makeAuthProvider(() => nowMs, false).verifyCrossOriginToken(validJwt)).toBeNull();
  });
});

describe("QuotaCircuitBreaker", () => {
  const limits: QuotaLimits = { d1_reads: 1_000, d1_writes: 100, r2_class_a: 1_000, r2_class_b: 1_000, sfu_egress_bytes: 1_000, do_requests: 1_000 };
  const snap = (overrides: Partial<QuotaUsageSnapshot["counts"]> = {}): QuotaUsageSnapshot => ({
    windowDayUtc: "2026-04-01",
    windowMonthUtc: "2026-04",
    capturedAtUtcMs: 1_700_000_000_000,
    counts: { d1_reads: 0, d1_writes: 0, r2_class_a: 0, r2_class_b: 0, sfu_egress_bytes: 0, do_requests: 0, ...overrides },
  });

  it("transitions across normal, warn, shed_optional, and hard_cap boundaries", () => {
    const breaker = new QuotaCircuitBreaker(limits);
    expect(breaker.evaluate(snap({ d1_writes: 69 }), { optional: true })).toMatchObject({ state: "normal", allowed: true, shedOptional: false });
    expect(breaker.evaluate(snap({ d1_writes: 70 }), { optional: true })).toMatchObject({ state: "warn", allowed: true, shedOptional: false });
    expect(breaker.evaluate(snap({ d1_writes: 85 }), { optional: true })).toMatchObject({ state: "shed_optional", allowed: false, shedOptional: true });
    expect(breaker.evaluate(snap({ d1_writes: 85 }), { optional: false })).toMatchObject({ state: "shed_optional", allowed: true, shedOptional: true });
    expect(breaker.evaluate(snap({ d1_writes: 95 }), { metric: "d1_writes", delta: 5, optional: false })).toMatchObject({
      state: "hard_cap",
      allowed: false,
      shedOptional: true,
      exceededMetrics: ["d1_writes"],
    });
  });

  it("satisfies threshold monotonicity invariants under fast-check fuzzing", () => {
    fc.assert(
      fc.property(fc.integer({ min: 10, max: 10_000 }), fc.integer({ min: 0, max: 12_000 }), fc.boolean(), (limit, count, optional) => {
        const decision = new QuotaCircuitBreaker({ ...limits, d1_reads: limit }).evaluate(snap({ d1_reads: count }), { optional });
        const ratio = count / limit;
        const expectedState =
          ratio >= DEFAULT_QUOTA_THRESHOLDS.hardCapRatio
            ? "hard_cap"
            : ratio >= DEFAULT_QUOTA_THRESHOLDS.shedOptionalRatio
              ? "shed_optional"
              : ratio >= DEFAULT_QUOTA_THRESHOLDS.warnRatio
                ? "warn"
                : "normal";
        expect(decision.state).toBe(expectedState);
        expect(decision.allowed).toBe(expectedState !== "hard_cap" && !(expectedState === "shed_optional" && optional));
      }),
    );
  });
});

describe("LocalDatabase", () => {
  it("supports parameterized query/execute, atomic batch, transaction commit/rollback, and close", async () => {
    const db = new LocalDatabase();
    db.execRaw("CREATE TABLE items (id TEXT PRIMARY KEY, active INTEGER NOT NULL, val INTEGER NOT NULL)");
    try {
      expect((await db.execute("INSERT INTO items (id, active, val) VALUES (?, ?, ?)", ["a", true, 10])).rowsWritten).toBe(1);
      expect(await db.batch([])).toEqual([]);
      await expect(
        db.batch([
          { sql: "INSERT INTO items (id, active, val) VALUES (?, ?, ?)", params: ["b", false, 20] },
          { sql: "INSERT INTO items (id, active, val) VALUES (?, ?, ?)", params: ["a", true, 30] },
        ]),
      ).rejects.toThrow();
      expect((await db.query<{ id: string }>("SELECT id FROM items")).rows).toHaveLength(1);

      await expect(
        db.transaction(async (tx) => {
          await tx.execute("INSERT INTO items (id, active, val) VALUES (?, ?, ?)", ["c", true, 40]);
          throw new Error("abort tx");
        }),
      ).rejects.toThrow("abort tx");
      expect((await db.query<{ id: string }>("SELECT id FROM items")).rows).toHaveLength(1);

      await Promise.all([
        db.transaction((tx) => tx.execute("INSERT INTO items (id, active, val) VALUES (?, ?, ?)", ["c", true, 40])),
        db.transaction((tx) => tx.execute("INSERT INTO items (id, active, val) VALUES (?, ?, ?)", ["d", false, 50])),
      ]);
      const rows = await db.query<{ id: string; active: number }>("SELECT id, active FROM items ORDER BY id ASC");
      expect(rows.rows.map((r) => ({ id: r.id, active: r.active }))).toEqual([
        { id: "a", active: 1 },
        { id: "c", active: 1 },
        { id: "d", active: 0 },
      ]);
    } finally {
      db.close();
    }
    await expect(db.query("SELECT 1")).rejects.toThrow(/closed/);
  });
});

describe("RealtimeVoiceTransport & TurnstileBotGuard", () => {
  it("RealtimeVoiceTransport handles happy path, timeout abort, and HTTP 500 fail-closed", async () => {
    const okTransport = new RealtimeVoiceTransport({
      appId: "app-1",
      apiToken: "tok-1",
      nowFn: () => 1_700_000_000_000,
      fetchFn: async (input, init) => {
        const target = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (init?.method === "DELETE") return new Response(null, { status: 404 });
        if (target.endsWith("/rooms")) return Response.json({ success: true, result: { roomId: "ch-1:sess-1" } });
        return Response.json({ success: true, result: { token: "sfu-jwt-1" } });
      },
    });
    expect(await okTransport.ensureRoom({ channelId: "ch-1", sessionId: "sess-1", maxPublishers: 2 })).toEqual({ roomId: "ch-1:sess-1" });
    expect(
      await okTransport.mintParticipantToken({ channelId: "ch-1", sessionId: "sess-1", participantId: "host-1", role: "host", ttlSeconds: 120 }),
    ).toEqual({ token: "sfu-jwt-1", roomId: "ch-1:sess-1", expiresAtUtcMs: 1_700_000_120_000 });
    await expect(okTransport.closeRoom("ch-1", "sess-1")).resolves.toBeUndefined();

    const timeoutTransport = new RealtimeVoiceTransport({ appId: "app-1", apiToken: "tok-1", timeoutMs: 15, fetchFn: createAbortAwareHangingFetch() });
    await expect(timeoutTransport.ensureRoom({ channelId: "ch-1", sessionId: "sess-1", maxPublishers: 1 })).rejects.toThrow(VoiceTransportError);

    const errTransport = new RealtimeVoiceTransport({ appId: "app-1", apiToken: "tok-1", fetchFn: async () => new Response("err", { status: 500 }) });
    await expect(errTransport.ensureRoom({ channelId: "ch-1", sessionId: "sess-1", maxPublishers: 1 })).rejects.toMatchObject({
      name: "VoiceTransportError",
      statusCode: 500,
    });
  });

  it("TurnstileBotGuard handles happy path, hostname mismatch, timeout abort, and HTTP 500 fail-closed", async () => {
    const okGuard = new TurnstileBotGuard({
      secretKey: "ts-secret",
      expectedHostname: "radio.example.com",
      fetchFn: async () => Response.json({ success: true, hostname: "radio.example.com" }),
    });
    expect(await okGuard.verifyToken("tok-ok", "actor-1")).toEqual({ verified: true, reason: null });
    expect(await okGuard.verifyToken("  ", "actor-1")).toEqual({ verified: false, reason: "Missing bot verification token" });

    const mismatchGuard = new TurnstileBotGuard({
      secretKey: "ts-secret",
      expectedHostname: "radio.example.com",
      fetchFn: async () => Response.json({ success: true, hostname: "evil.example.com" }),
    });
    expect(await mismatchGuard.verifyToken("tok", "actor-1")).toEqual({ verified: false, reason: "Bot verification hostname mismatch" });

    const timeoutGuard = new TurnstileBotGuard({ secretKey: "ts-secret", timeoutMs: 15, fetchFn: createAbortAwareHangingFetch() });
    expect(await timeoutGuard.verifyToken("tok", "actor-1")).toEqual({ verified: false, reason: "Bot verification service unavailable" });

    const serverErrGuard = new TurnstileBotGuard({ secretKey: "ts-secret", fetchFn: async () => new Response("boom", { status: 500 }) });
    expect(await serverErrGuard.verifyToken("tok", "actor-1")).toEqual({ verified: false, reason: "Bot verification service error" });
  });
});
