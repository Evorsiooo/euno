import { TEST_HTTP_POLICY } from "./support/httpPolicy";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { CLOUDFLARE_USAGE_PRESETS } from "../../platform/adapters/cloudflare/usagePresets";
import { declareCloudflareUsage } from "../../platform/adapters/cloudflare/usageSources";
import {
  CachedUsageEvaluator,
  MemoryUsageSettingsStore,
  MemoryUsageStore,
  MetricRegistry,
  findUsagePreset,
  presetToLimits,
} from "../../platform/adapters/usage";
import { makePrincipal, type SessionPrincipal } from "../../platform/contracts";
import { registerRoutes, type RouteRuntimeDeps } from "../../worker/http/defineRoute";
import { createApiRoutes, type UsageAdminServices } from "../../worker/routes";

type Bindings = Record<string, never>;
const NOW = Date.UTC(2026, 5, 10, 12);

const principal = (role: SessionPrincipal["role"], channelIds: readonly string[] | "all"): SessionPrincipal =>
  makePrincipal({
    userId: `u-${role}`, role, channels: channelIds === "all" ? { kind: "all" } : { kind: "channels", channelIds }, issuedAtUtcMs: NOW, expiresAtUtcMs: NOW + 3_600_000,
  });

function build(who: SessionPrincipal | null, withServices = true) {
  const registry = new MetricRegistry();
  declareCloudflareUsage(registry);
  const store = new MemoryUsageStore();
  const settingsStore = new MemoryUsageSettingsStore();
  const evaluator = new CachedUsageEvaluator({ registry, store, settingsStore, nowFn: () => NOW });
  const admin: UsageAdminServices = {
    evaluator, settingsStore,
    listPresets: () => CLOUDFLARE_USAGE_PRESETS.map(({ id, name, provider, checkedOn, sourceUrl }) => ({ id, name, provider, checkedOn, sourceUrl })),
    presetLimits: (id) => { const p = findUsagePreset(CLOUDFLARE_USAGE_PRESETS, id); return p === undefined ? null : presetToLimits(p, registry); },
  };
  const deps: RouteRuntimeDeps<Bindings> = {
    authenticate: () => Promise.resolve({ authenticated: who !== null, principal: who }),
    checkRateLimit: () => Promise.resolve({ allowed: true, remaining: 1, resetAtUtcMs: NOW }),
    recheckPrincipal: async (p) => p, resolveHttpPolicy: TEST_HTTP_POLICY,
    deriveActorKey: () => Promise.resolve("actor"),
  };
  const app = new Hono<{ Bindings: Bindings }>();
  registerRoutes(app, createApiRoutes<Bindings>(withServices ? { resolveUsageAdmin: () => admin } : undefined), deps);
  return { app, store, settingsStore, evaluator };
}

const json = (method: string, body: unknown) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const REQUESTS: readonly (readonly [string, string, unknown])[] = [
  ["GET", "/api/admin/usage", undefined],
  ["PUT", "/api/admin/usage", {}],
  ["POST", "/api/admin/usage/preset", { presetIds: ["cloudflare-workers-free"] }],
];
const call = (app: Hono<{ Bindings: Bindings }>, [method, path, body]: readonly [string, string, unknown]) =>
  app.request(`http://localhost${path}`, body === undefined ? { method } : json(method, body));

describe("admin usage routes access", () => {
  it("answers 401 to anonymous callers and 403 to everyone except an admin with access to every channel", async () => {
    for (const req of REQUESTS) {
      expect((await call(build(null).app, req)).status).toBe(401);
      for (const who of [principal("listener", "all"), principal("dj", "all"), principal("admin", ["default"])]) {
        expect((await call(build(who).app, req)).status).toBe(403);
      }
      expect((await call(build(principal("admin", "all")).app, req)).status).toBe(200);
    }
  });

  it("answers a generic 503 when the services are not configured", async () => {
    for (const req of REQUESTS) {
      const res = await call(build(principal("admin", "all"), false).app, req);
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ ok: false, error: { code: "SERVICE_UNAVAILABLE", message: "Service unavailable" } });
    }
  });
});

describe("admin usage routes behaviour", () => {
  const admin = principal("admin", "all");

  it("GET shows every declared source, the settings in force, saved limits and the presets", async () => {
    const { app, store } = build(admin);
    await store.addUsage([{ metric: "http.requests", provider: "cloudflare-workers", window: "day", amount: 12 }], NOW);
    const body = await (await call(app, ["GET", "/api/admin/usage", undefined])).json<{
      ok: boolean; overview: { settings: { limitsEnabled: boolean }; rows: { source: { provider: string }; decision: { used: number; enforced: boolean } }[] };
      limits: unknown[]; presets: { id: string; sourceUrl: string }[];
    }>();
    expect(body.ok).toBe(true);
    expect(body.overview.settings.limitsEnabled).toBe(true);
    expect(body.overview.rows).toHaveLength(5);
    expect(body.overview.rows.find((r) => r.source.provider === "cloudflare-workers")?.decision).toMatchObject({ used: 12, enforced: false });
    expect(body.limits).toEqual([]);
    expect(body.presets.map((p) => p.id)).toContain("cloudflare-d1-free");
  });

  it("PUT saves switches and limits, and the next GET sees them at once despite the cache (in this process; other instances catch up when their cache expires)", async () => {
    const { app } = build(admin);
    await call(app, ["GET", "/api/admin/usage", undefined]);
    const change = {
      settings: { limitsEnabled: false, protectionEnabled: true, cacheSeconds: 30, flushIntervalSeconds: 10 },
      upsertLimits: [{ scope: "site", provider: "cloudflare-workers", metric: "http.requests", softLimit: 5, hardLimit: 10, enabled: true }],
    };
    expect((await call(app, ["PUT", "/api/admin/usage", change])).status).toBe(200);
    const body = await (await call(app, ["GET", "/api/admin/usage", undefined])).json<{ overview: { settings: { limitsEnabled: boolean } }; limits: { hardLimit: number }[] }>();
    expect(body.overview.settings.limitsEnabled).toBe(false);
    expect(body.limits[0]?.hardLimit).toBe(10);
    const del = { deleteLimits: [{ scope: "site", provider: "cloudflare-workers", metric: "http.requests" }] };
    expect((await call(app, ["PUT", "/api/admin/usage", del])).status).toBe(200);
    expect((await (await call(app, ["GET", "/api/admin/usage", undefined])).json<{ limits: unknown[] }>()).limits).toEqual([]);
  });

  it("PUT refuses invalid values with a generic 400 and saves nothing", async () => {
    const { app, settingsStore } = build(admin);
    const lim = { scope: "site", provider: "p", metric: "a.b", softLimit: 1, hardLimit: 2, enabled: true };
    const bad: unknown[] = [
      { upsertLimits: [{ ...lim, softLimit: 3 }] }, { upsertLimits: [{ ...lim, hardLimit: -1 }] }, { upsertLimits: [{ ...lim, hardLimit: 1.5 }] },
      { upsertLimits: [{ ...lim, enabled: "yes" }] }, { settings: { limitsEnabled: true } },
      { settings: { limitsEnabled: true, protectionEnabled: true, cacheSeconds: -1, flushIntervalSeconds: 10 } },
      { unknown: 1 }, { upsertLimits: Array.from({ length: 101 }, () => lim) },
      { upsertLimits: Array.from({ length: 60 }, () => lim), deleteLimits: Array.from({ length: 41 }, () => ({ scope: "site", provider: "p", metric: "a.b" })) },
    ];
    for (const body of bad) {
      const res = await call(app, ["PUT", "/api/admin/usage", body]);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ ok: false, error: { code: "INVALID_INPUT", message: "Invalid request parameters" } });
    }
    expect(await settingsStore.listLimits()).toEqual([]);
    expect(await settingsStore.loadSettings()).toBeNull();
  });

  it("POST preset applies editable limits explicitly, and answers 404 for an unknown preset", async () => {
    const { app, settingsStore } = build(admin);
    expect(await settingsStore.listLimits()).toEqual([]);
    const res = await call(app, ["POST", "/api/admin/usage/preset", { presetIds: ["cloudflare-d1-free"] }]);
    expect(await res.json()).toEqual({ ok: true, applied: 2 });
    expect((await settingsStore.listLimits()).map((l) => l.metric).sort()).toEqual(["db.rows_read", "db.rows_written"]);
    const missing = await call(app, ["POST", "/api/admin/usage/preset", { presetIds: ["nope"] }]);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ ok: false, error: { code: "NOT_FOUND", message: "Not found" } });
  });
});
