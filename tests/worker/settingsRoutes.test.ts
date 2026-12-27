import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { makePrincipal, type RateLimitRequest, type SessionPrincipal } from "../../platform/contracts";
import { SETTINGS_GROUPS, SETTINGS_GROUP_KEYS, STUDIO_LEASE_GROUP } from "../../platform/settings";
import { createRuntimeDeps } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { registerRoutes } from "../../worker/http/defineRoute";
import { createApiRoutes, type SettingsRuntime } from "../../worker/routes";
import { makeServices, openSlot } from "./support/services";

const NOW = Date.UTC(2026, 5, 10, 12);
const SECRET = "euno-session-secret-0123456789abcdef";
type Bindings = Record<string, never>;

const principal = (role: SessionPrincipal["role"], channels: "all" | readonly string[] = "all"): SessionPrincipal =>
  makePrincipal({
    userId: `u-${role}`,
    role,
    channels: channels === "all" ? { kind: "all" } : { kind: "channels", channelIds: channels },
    issuedAtUtcMs: NOW,
    expiresAtUtcMs: NOW + 3_600_000,
  });

function build(who: SessionPrincipal | null, withSettings = true) {
  const services = makeServices();
  const seen: RateLimitRequest[] = [];
  const settings: SettingsRuntime | null = withSettings ? services.settings : null;
  const app = new Hono<{ Bindings: Bindings }>();
  const deps = {
    ...createRuntimeDeps({ ...services, settings }, parseAppConfig({ SESSION_SECRET: SECRET })),
    authenticate: () => Promise.resolve({ authenticated: who !== null, principal: who }),
    // The stored-account re-check has its own tests (accountRoutes.test.ts); here the caller is given.
    recheckPrincipal: (p: SessionPrincipal) => Promise.resolve(p),
    checkRateLimit: (req: RateLimitRequest) => {
      seen.push(req);
      return Promise.resolve({ allowed: true, remaining: 1, resetAtUtcMs: NOW });
    },
    deriveActorKey: () => Promise.resolve("actor"),
  };
  registerRoutes(
    app,
    createApiRoutes<Bindings>({ resolveCoordinator: () => services.coordinator, resolveSettings: () => settings, resolveSchedule: openSlot }),
    deps,
  );
  return { app, seen, services };
}

const put = (body: unknown) => ({ method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const admin = principal("admin");

describe("admin settings routes", () => {
  it("answer 401 to anonymous callers and 403 to everyone except an admin with access to every channel", async () => {
    for (const key of SETTINGS_GROUP_KEYS) {
      const path = `/api/admin/settings/${key}`;
      const body = SETTINGS_GROUPS[key].defaults;
      expect((await build(null).app.request(path)).status).toBe(401);
      expect((await build(null).app.request(path, put(body))).status).toBe(401);
      for (const who of [principal("listener"), principal("dj"), principal("admin", ["default"])]) {
        expect((await build(who).app.request(path)).status).toBe(403);
        expect((await build(who).app.request(path, put(body))).status).toBe(403);
      }
    }
  });

  it("show the defaults, save a replacement, and show it back", async () => {
    const { app, services } = build(admin);
    const path = "/api/admin/settings/studioLease";
    expect(await (await app.request(path)).json()).toEqual({ ok: true, settings: STUDIO_LEASE_GROUP.defaults });
    const next = { minTtlSeconds: 10, maxTtlSeconds: 90, defaultTtlSeconds: 40 };
    expect((await app.request(path, put(next))).status).toBe(200);
    expect(await (await app.request(path)).json()).toEqual({ ok: true, settings: next });
    expect(await services.settings.get("studioLease")).toEqual(next);
  });

  it("answer a generic 400 to values outside their bounds, partial or unknown fields, and save nothing", async () => {
    const { app, services } = build(admin);
    const path = "/api/admin/settings/studioLease";
    for (const bad of [{ minTtlSeconds: 0, maxTtlSeconds: 90, defaultTtlSeconds: 40 }, { minTtlSeconds: 10 }, { ...STUDIO_LEASE_GROUP.defaults, extra: true }, { minTtlSeconds: 50, maxTtlSeconds: 90, defaultTtlSeconds: 40 }]) {
      const res = await app.request(path, put(bad));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ ok: false, error: { code: "INVALID_INPUT", message: "Invalid request parameters" } });
    }
    expect(await services.settings.get("studioLease")).toEqual(STUDIO_LEASE_GROUP.defaults);
  });

  it("answer a generic 503 when no settings service is set up", async () => {
    const { app } = build(admin, false);
    for (const res of [await app.request("/api/admin/settings/voice"), await app.request("/api/admin/settings/voice", put(SETTINGS_GROUPS.voice.defaults)), await app.request("/api/station-settings")]) {
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ ok: false, error: { code: "SERVICE_UNAVAILABLE", message: "Service unavailable" } });
    }
  });
});

describe("GET /api/station-settings", () => {
  it("is public, shows only the groups the browser needs, and takes its cache time from the settings", async () => {
    const { app, services } = build(null);
    const res = await app.request("/api/station-settings");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=5, stale-while-revalidate=10");
    const body = await res.json<{ settings: Record<string, unknown> }>();
    const expected = SETTINGS_GROUP_KEYS.filter((k) => SETTINGS_GROUPS[k].audience === "public");
    expect(Object.keys(body.settings).sort()).toEqual([...expected].sort());
    for (const hidden of ["voice", "rateLimits", "security", "server", "trackSelection", "studioLease"]) {
      expect(body.settings).not.toHaveProperty(hidden);
    }
    expect(body.settings["playback"]).toEqual(SETTINGS_GROUPS.playback.defaults);
    await services.settings.save("server", { ...SETTINGS_GROUPS.server.defaults, publicCacheMaxAgeSeconds: 99, publicCacheStaleSeconds: 7 });
    expect((await app.request("/api/station-settings")).headers.get("cache-control")).toBe("public, max-age=99, stale-while-revalidate=7");
  });

  it("shows a saved change to the playback settings", async () => {
    const { app, services } = build(null);
    await services.settings.save("playback", { ...SETTINGS_GROUPS.playback.defaults, preloadLeadMs: 120_000 });
    const body = await (await app.request("/api/station-settings")).json<{ settings: { playback: { preloadLeadMs: number } } }>();
    expect(body.settings.playback.preloadLeadMs).toBe(120_000);
  });
});

describe("health cache time", () => {
  it("comes from the server settings", async () => {
    const { app, services } = build(null);
    expect((await app.request("/api/health")).headers.get("cache-control")).toBe("public, max-age=5, stale-while-revalidate=10");
    await services.settings.save("server", { ...SETTINGS_GROUPS.server.defaults, publicCacheMaxAgeSeconds: 20, publicCacheStaleSeconds: 40 });
    expect((await app.request("/api/health")).headers.get("cache-control")).toBe("public, max-age=20, stale-while-revalidate=40");
  });
});

describe("studio lease lifetime", () => {
  const lease = (ttlSeconds?: number) => put({ channelId: "default", ...(ttlSeconds === undefined ? {} : { ttlSeconds }) });
  const dj = principal("dj", ["default"]);

  it("uses the stored default when none is asked for, and the stored bounds otherwise", async () => {
    const { app, services } = build(dj);
    await services.settings.save("studioLease", { minTtlSeconds: 20, maxTtlSeconds: 100, defaultTtlSeconds: 50 });
    const before = Date.now();
    const ok = await (await app.request("/api/studio/lease/acquire", { ...lease(), method: "POST" })).json<{ lease: { expiresAtUtcMs: number } }>();
    expect(ok.lease.expiresAtUtcMs - before).toBeGreaterThanOrEqual(49_000);
    expect(ok.lease.expiresAtUtcMs - before).toBeLessThanOrEqual(51_000);
    for (const [ttl, status] of [[19, 400], [20, 200], [100, 200], [101, 400]] as const) {
      expect((await app.request("/api/studio/lease/renew", { ...lease(ttl), method: "POST" })).status, `ttl ${ttl}`).toBe(status);
    }
  });

  it("keeps the old behaviour with the seed defaults", async () => {
    const { app } = build(dj);
    expect((await app.request("/api/studio/lease/acquire", { ...lease(4), method: "POST" })).status).toBe(400);
    expect((await app.request("/api/studio/lease/acquire", { ...lease(301), method: "POST" })).status).toBe(400);
    expect((await app.request("/api/studio/lease/acquire", { ...lease(5), method: "POST" })).status).toBe(200);
  });
});

describe("route rate limits", () => {
  it("use the admin's saved limit for the route scope and fall back to the route's own numbers", async () => {
    const { app, seen, services } = build(admin);
    await app.request("/api/admin/settings/studioLease");
    expect(seen.at(-1)).toMatchObject({ key: "route:admin.settings.read:actor:actor", maxRequests: 60, windowSeconds: 60 });
    await services.settings.save("rateLimits", { ...SETTINGS_GROUPS.rateLimits.defaults, "admin.settings.read": { maxRequests: 7, windowSeconds: 11 } });
    await app.request("/api/admin/settings/studioLease");
    expect(seen.at(-1)).toMatchObject({ maxRequests: 7, windowSeconds: 11 });
  });

  it("table lists every route scope, with the same numbers the route carries as its seed", () => {
    const routes = createApiRoutes<Bindings>();
    const scopes = new Map<string, { maxRequests: number; windowSeconds: number }>();
    for (const route of routes) {
      if (route.rateLimit.mode === "coordinator") scopes.set(route.rateLimit.scope, route.rateLimit);
    }
    const table: Record<string, unknown> = SETTINGS_GROUPS.rateLimits.defaults;
    expect([...scopes.keys()].sort()).toEqual(Object.keys(table).sort());
    for (const [scope, seed] of scopes) {
      expect(table[scope], scope).toEqual({ maxRequests: seed.maxRequests, windowSeconds: seed.windowSeconds });
    }
  });

  it("keep working when the settings cannot be read", async () => {
    const services = makeServices();
    const failing = { ...services, settings: { ...services.settings, get: () => Promise.reject(new Error("down")) } as unknown as typeof services.settings };
    const deps = createRuntimeDeps(failing, parseAppConfig({ SESSION_SECRET: SECRET }));
    expect(await deps.resolveRateLimit?.("admin.ping", { maxRequests: 3, windowSeconds: 4 })).toEqual({ maxRequests: 3, windowSeconds: 4 });
  });
});
