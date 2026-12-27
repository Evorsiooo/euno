import { TEST_HTTP_POLICY } from "./support/httpPolicy";
import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { WebCryptoAuthProvider } from "../../platform/adapters/auth";
import { DEFAULT_CLEANUP_SETTINGS, SqlCleanupSettingsStore } from "../../platform/adapters/cleanup";
import { makePrincipal, type SessionPrincipal } from "../../platform/contracts";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { registerRoutes, type RouteRuntimeDeps } from "../../worker/http/defineRoute";
import { createApiRoutes } from "../../worker/routes";
import { createCleanupServices } from "../../worker/services";
import { LocalDatabase, LocalObjectStorage } from "../../platform/adapters/local";
import { makeServices, openTestDatabase, scheduleAlways, seedUser } from "./support/services";

function openFullDatabase(): LocalDatabase {
  const db = new LocalDatabase();
  for (const file of ["0000_married_madrox.sql", "0001_dapper_harry_osborn.sql", "0002_tidy_goblin_queen.sql", "0004_sql_coordinator_tables.sql"]) {
    db.execRaw(readFileSync(new URL(`../../drizzle/migrations/${file}`, import.meta.url), "utf8").replaceAll("--> statement-breakpoint", ""));
  }
  return db;
}

type Bindings = Record<string, never>;
const NOW = Date.UTC(2026, 5, 10, 12);
const SECRET = "euno-session-secret-0123456789abcdef";

const principal = (role: SessionPrincipal["role"], channelIds: readonly string[] | "all"): SessionPrincipal =>
  makePrincipal({
    userId: `u-${role}`, role, channels: channelIds === "all" ? { kind: "all" } : { kind: "channels", channelIds }, issuedAtUtcMs: NOW, expiresAtUtcMs: NOW + 3_600_000,
  });

function build(who: SessionPrincipal | null, withServices = true) {
  const settingsStore = new SqlCleanupSettingsStore(openTestDatabase());
  const invalidate = vi.fn();
  const deps: RouteRuntimeDeps<Bindings> = {
    authenticate: () => Promise.resolve({ authenticated: who !== null, principal: who }),
    checkRateLimit: () => Promise.resolve({ allowed: true, remaining: 1, resetAtUtcMs: NOW }),
    recheckPrincipal: async (p) => p, resolveHttpPolicy: TEST_HTTP_POLICY,
    deriveActorKey: () => Promise.resolve("actor"),
  };
  const app = new Hono<{ Bindings: Bindings }>();
  registerRoutes(app, createApiRoutes<Bindings>(withServices ? { resolveCleanupAdmin: () => ({ settingsStore, invalidate }) } : undefined), deps);
  return { app, settingsStore, invalidate };
}

const put = (body: unknown) => ({ method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const admin = principal("admin", "all");

describe("admin cleanup routes", () => {
  it("answers 401 to anonymous callers and 403 to everyone except an admin with access to every channel", async () => {
    for (const init of [{ method: "GET" }, put(DEFAULT_CLEANUP_SETTINGS)]) {
      expect((await build(null).app.request("http://localhost/api/admin/cleanup", init)).status).toBe(401);
      for (const who of [principal("listener", "all"), principal("dj", "all"), principal("admin", ["default"])]) {
        expect((await build(who).app.request("http://localhost/api/admin/cleanup", init)).status).toBe(403);
      }
      expect((await build(admin).app.request("http://localhost/api/admin/cleanup", init)).status).toBe(200);
    }
  });

  it("answers a generic 503 when the services are not configured", async () => {
    for (const init of [{ method: "GET" }, put(DEFAULT_CLEANUP_SETTINGS)]) {
      const res = await build(admin, false).app.request("http://localhost/api/admin/cleanup", init);
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ ok: false, error: { code: "SERVICE_UNAVAILABLE", message: "Service unavailable" } });
    }
  });

  it("shows the defaults, saves new settings, and tells the trigger to reload", async () => {
    const { app, invalidate } = build(admin);
    expect(await (await app.request("http://localhost/api/admin/cleanup")).json()).toEqual({ ok: true, settings: DEFAULT_CLEANUP_SETTINGS });
    const next = { ...DEFAULT_CLEANUP_SETTINGS, enabled: false, intervalSeconds: 3_600 };
    expect((await app.request("http://localhost/api/admin/cleanup", put(next))).status).toBe(200);
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(await (await app.request("http://localhost/api/admin/cleanup")).json()).toEqual({ ok: true, settings: next });
  });

  it("rejects invalid, partial and unknown fields without changing anything", async () => {
    const { app, invalidate } = build(admin);
    const bad = [
      { ...DEFAULT_CLEANUP_SETTINGS, intervalSeconds: 1 },
      { ...DEFAULT_CLEANUP_SETTINGS, batchSize: 0 },
      { enabled: true },
      { ...DEFAULT_CLEANUP_SETTINGS, extra: 1 },
    ];
    for (const body of bad) {
      expect((await app.request("http://localhost/api/admin/cleanup", put(body))).status).toBe(400);
    }
    expect(invalidate).not.toHaveBeenCalled();
    expect(await (await app.request("http://localhost/api/admin/cleanup")).json()).toEqual({ ok: true, settings: DEFAULT_CLEANUP_SETTINGS });
  });
});

async function sessionCookie(role: "admin" | "dj" | "listener"): Promise<string> {
  const provider = new WebCryptoAuthProvider({
    session: { cookieName: "euno_session", sessionSecret: SECRET, ttlSeconds: 86_400, secure: true, sameSite: "Lax", path: "/" },
  });
  const header = await provider.issueSessionCookie({ userId: `u-${role}`, role, channels: role === "admin" ? { kind: "all" } : { kind: "channels", channelIds: ["default"] } });
  return header.split(";")[0] ?? "";
}

describe("createApp lazy cleanup hook", () => {
  const poke = vi.fn(async () => undefined);
  const cleanup = { settingsStore: new SqlCleanupSettingsStore(openTestDatabase()), poke, invalidate: () => undefined };
  const services = makeServices({ cleanup });
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: SECRET }));
  beforeAll(async () => {
    for (const role of ["admin", "dj", "listener"] as const) await seedUser(services, `u-${role}`, role);
    await scheduleAlways(services, "u-dj");
  });
  const studioAcquire = async (cookie: string) =>
    app.request("http://localhost/api/studio/lease/acquire", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ channelId: "default", ttlSeconds: 30 }),
    });

  it("pokes after successful admin and studio requests", async () => {
    poke.mockClear();
    expect((await app.request("http://localhost/api/admin/cleanup", { headers: { cookie: await sessionCookie("admin") } })).status).toBe(200);
    expect(poke).toHaveBeenCalledTimes(1);
    expect((await studioAcquire(await sessionCookie("dj"))).status).toBe(200);
    expect(poke).toHaveBeenCalledTimes(2);
  });

  it("does not poke after failed requests or on public routes", async () => {
    poke.mockClear();
    expect((await app.request("http://localhost/api/admin/cleanup")).status).toBe(401);
    expect((await app.request("http://localhost/api/admin/cleanup", { headers: { cookie: await sessionCookie("dj") } })).status).toBe(403);
    expect((await studioAcquire(await sessionCookie("listener"))).status).toBe(403);
    await app.request("http://localhost/api/health");
    await app.request("http://localhost/api/clock?channelId=main");
    expect(poke).not.toHaveBeenCalled();
  });

  it("does not hold back the answer while cleanup runs", async () => {
    poke.mockImplementationOnce(() => new Promise<undefined>(() => undefined));
    const res = await app.request("http://localhost/api/admin/cleanup", { headers: { cookie: await sessionCookie("admin") } });
    expect(res.status).toBe(200);
  });

  it("works with no cleanup services", async () => {
    const bareServices = makeServices();
    await seedUser(bareServices, "u-admin", "admin");
    const bare = createApp(bareServices, parseAppConfig({ SESSION_SECRET: SECRET }));
    const res = await bare.request("http://localhost/api/admin/cleanup", { headers: { cookie: await sessionCookie("admin") } });
    expect(res.status).toBe(503);
  });
});

describe("createCleanupServices", () => {
  it("builds settings and a trigger over the host's database and storage", async () => {
    const db = openFullDatabase();
    const sweepLog = vi.fn();
    const services = createCleanupServices({
      db,
      storage: new LocalObjectStorage({ targets: [{ targetId: "t1", provider: "local", publicBaseUrl: "https://cdn.example.com/", softCapBytes: 100, priority: 1, enabled: true }] }),
      log: sweepLog,
      nowFn: () => NOW,
    });
    expect(await services.settingsStore.load()).toEqual(DEFAULT_CLEANUP_SETTINGS);
    await services.poke();
    const claim = await db.query<{ updated_at_utc_ms: number }>("SELECT updated_at_utc_ms FROM app_settings WHERE key = 'cleanup.lastRun'");
    expect(claim.rows[0]?.updated_at_utc_ms).toBe(NOW);
    expect(sweepLog).not.toHaveBeenCalled();
    services.invalidate();
  });
});

describe("afterRoute hook safety", () => {
  it("keeps the answer when the hook throws at once or rejects", async () => {
    const hook = (impl: () => Promise<void>): RouteRuntimeDeps<Bindings> => ({
      authenticate: () => Promise.resolve({ authenticated: false, principal: null }),
      checkRateLimit: () => Promise.resolve({ allowed: true, remaining: 1, resetAtUtcMs: NOW }),
      recheckPrincipal: async (p) => p, resolveHttpPolicy: TEST_HTTP_POLICY,
      deriveActorKey: () => Promise.resolve("actor"),
      afterRoute: impl,
    });
    for (const impl of [() => { throw new Error("sync"); }, () => Promise.reject(new Error("async"))]) {
      const app = new Hono<{ Bindings: Bindings }>();
      registerRoutes(app, createApiRoutes<Bindings>(), hook(impl));
      expect((await app.request("http://localhost/api/health")).status).toBe(200);
    }
  });
});
