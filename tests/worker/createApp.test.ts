import { describe, expect, it, vi } from "vitest";
import { AuthConfigError, WebCryptoAuthProvider } from "../../platform/adapters/auth";
import { LocalCoordinator } from "../../platform/adapters/local";
import { makePrincipal } from "../../platform/contracts";
import { createApp, createRuntimeDeps } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { makeServices, scheduleAlways, seedUser } from "./support/services";

const STRONG_SESSION_SECRET = "euno-session-secret-0123456789abcdef";
const STRONG_SSO_SECRET = "euno-cross-origin-sso-0123456789abcdef";
const SESSION = { SESSION_SECRET: STRONG_SESSION_SECRET } as const;

function quietly<T>(run: () => T): { result: T; errors: number } {
  const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    const result = run();
    return { result, errors: spy.mock.calls.length };
  } finally {
    spy.mockRestore();
  }
}

const b64 = (v: string | Uint8Array): string =>
  btoa(typeof v === "string" ? v : String.fromCharCode(...v)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

async function ssoToken(secret: string, claims: Record<string, unknown> = {}): Promise<string> {
  const nowSec = Math.trunc(Date.now() / 1_000);
  const input = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify({
    iss: "euno", aud: "euno-api", sub: "dj-1", role: "dj", channels: ["default"], iat: nowSec - 5, nbf: nowSec - 5, exp: nowSec + 120, ...claims,
  }))}`;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `${input}.${b64(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(input))))}`;
}

async function sessionCookie(role: "admin" | "dj", userId = `u-${role}`): Promise<string> {
  const provider = new WebCryptoAuthProvider({
    session: { cookieName: "euno_session", sessionSecret: STRONG_SESSION_SECRET, ttlSeconds: 86_400, secure: true, sameSite: "Lax", path: "/" },
  });
  const header = await provider.issueSessionCookie({ userId, role, channels: role === "admin" ? { kind: "all" } : { kind: "channels", channelIds: ["default"] } });
  return header.split(";")[0] ?? "";
}

describe("createApp start-up checks", () => {
  it("fails at start on a weak session secret or a weak SSO secret, naming nothing in the response path", () => {
    expect(() => createApp(makeServices(), parseAppConfig({ SESSION_SECRET: "too-short" }))).toThrow(AuthConfigError);
    expect(() => createApp(makeServices(), parseAppConfig({ ...SESSION, CROSS_ORIGIN_SSO_SECRET: "short-sso" }))).toThrow(AuthConfigError);
    expect(() => createApp(makeServices(), parseAppConfig({ ...SESSION, CROSS_ORIGIN_SSO_SECRET: STRONG_SSO_SECRET }))).not.toThrow();
  });

  it("starts without a session secret, logs one error line, keeps public routes up and protected routes closed", async () => {
    const { result: app, errors } = quietly(() => createApp(makeServices(), parseAppConfig({})));
    expect(errors).toBe(1);
    expect((await app.request("https://euno.test/api/health")).status).toBe(200);
    expect((await app.request("https://euno.test/api/admin/ping")).status).toBe(401);
  });

  it("an SSO secret alone does not open protected routes", async () => {
    const { result: app } = quietly(() => createApp(makeServices(), parseAppConfig({ CROSS_ORIGIN_SSO_SECRET: STRONG_SSO_SECRET })));
    expect((await app.request("https://euno.test/api/health")).status).toBe(200);
    const token = await ssoToken(STRONG_SSO_SECRET);
    expect((await app.request("https://euno.test/api/admin/ping", { headers: { authorization: `Bearer ${token}` } })).status).toBe(401);
  });
});

describe("authentication in the shared app", () => {
  it("accepts a valid SSO bearer token as a namespaced principal and rejects bad ones", async () => {
    const deps = createRuntimeDeps(makeServices(), parseAppConfig({ ...SESSION, CROSS_ORIGIN_SSO_SECRET: STRONG_SSO_SECRET }));
    const request = (authorization?: string) =>
      new Request("https://euno.test/api/studio/lease/acquire", authorization === undefined ? {} : { headers: { authorization } });

    const ok = await deps.authenticate(request(`Bearer ${await ssoToken(STRONG_SSO_SECRET)}`), {});
    expect(ok.principal?.userId).toBe("sso:dj-1");
    expect((await deps.authenticate(request(`bearer ${await ssoToken(STRONG_SSO_SECRET)}`), {})).authenticated).toBe(true);
    expect((await deps.authenticate(request(`Bearer ${await ssoToken("another-secret-0123456789abcdefghij")}`), {})).authenticated).toBe(false);
    expect((await deps.authenticate(request("Bearer "), {})).authenticated).toBe(false);
    expect((await deps.authenticate(request("Basic abc"), {})).authenticated).toBe(false);
    expect((await deps.authenticate(request(), {})).authenticated).toBe(false);
  });

  it("serves an authenticated admin the usage settings from the services it was given", async () => {
    const services = makeServices();
    await seedUser(services, "u-admin", "admin");
    await seedUser(services, "u-dj", "dj");
    const app = createApp(services, parseAppConfig(SESSION));
    const cookie = await sessionCookie("admin");
    const res = await app.request("https://euno.test/api/admin/usage", { headers: { cookie } });
    expect(res.status).toBe(200);
    const body = await res.json<{ ok: boolean }>();
    expect(body.ok).toBe(true);
    expect((await app.request("https://euno.test/api/admin/usage", { headers: { cookie: await sessionCookie("dj") } })).status).toBe(403);
  });

  it("runs the lease routes on the coordinator it was given", async () => {
    const coordinator = new LocalCoordinator();
    const services = makeServices({ coordinator });
    await seedUser(services, "dj-9", "dj");
    await scheduleAlways(services, "dj-9");
    const app = createApp(services, parseAppConfig(SESSION));
    const res = await app.request("https://euno.test/api/studio/lease/acquire", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: await sessionCookie("dj", "dj-9") },
      body: JSON.stringify({ channelId: "default", ttlSeconds: 30 }),
    });
    expect(res.status).toBe(200);
    expect((await coordinator.acquireLease({ channelId: "default", holderId: "dj-other", ttlSeconds: 30 })).acquired).toBe(false);
  });
});

describe("anonymous rate-limit keys", () => {
  const keyFor = (config: Record<string, string>, address: string | null, services = makeServices({ clientAddress: () => address })) =>
    createRuntimeDeps(services, parseAppConfig(config)).deriveActorKey(new Request("https://euno.test/api/clock"), null, {});

  it("uses the signed-in user for people who are signed in", async () => {
    const deps = createRuntimeDeps(makeServices(), parseAppConfig(SESSION));
    const principal = makePrincipal({ userId: "u-7", role: "dj", channels: { kind: "channels", channelIds: [] }, issuedAtUtcMs: 0, expiresAtUtcMs: 1 });
    expect(await deps.deriveActorKey(new Request("https://euno.test/"), principal, {})).toBe("user:u-7");
  });

  it("hashes the address with the configured salt, never exposing it, and separates salts and addresses", async () => {
    const a = await keyFor({ ...SESSION, IP_HASH_SALT: "salt-1" }, "203.0.113.9");
    expect(a).toMatch(/^anon:[0-9a-f]{16}$/);
    expect(a).not.toContain("203.0.113.9");
    expect(await keyFor({ ...SESSION, IP_HASH_SALT: "salt-1" }, "203.0.113.9")).toBe(a);
    expect(await keyFor({ ...SESSION, IP_HASH_SALT: "salt-2" }, "203.0.113.9")).not.toBe(a);
    expect(await keyFor({ ...SESSION, IP_HASH_SALT: "salt-1" }, "203.0.113.10")).not.toBe(a);
  });

  it("falls back to one shared bucket when the host gives no address, and uses a random salt when none is set", async () => {
    const config = { ...SESSION, IP_HASH_SALT: "salt-1" };
    expect(await keyFor(config, null)).toBe(await keyFor(config, "anonymous"));
    const deps = createRuntimeDeps(makeServices({ clientAddress: () => "203.0.113.9" }), parseAppConfig(SESSION));
    const first = await deps.deriveActorKey(new Request("https://euno.test/"), null, {});
    expect(first).toBe(await deps.deriveActorKey(new Request("https://euno.test/"), null, {}));
    expect(first).not.toBe(await keyFor({ ...SESSION, IP_HASH_SALT: "salt-1" }, "203.0.113.9"));
  });

  it("checks rate limits on the coordinator it was given", async () => {
    const coordinator = new LocalCoordinator();
    const spy = vi.spyOn(coordinator, "checkAndIncrementRateLimit");
    const deps = createRuntimeDeps(makeServices({ coordinator }), parseAppConfig(SESSION));
    const result = await deps.checkRateLimit({ key: "k", maxRequests: 1, windowSeconds: 60 }, {});
    expect(result.allowed).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
