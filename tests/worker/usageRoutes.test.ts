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
  type UsagePreset,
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

function build(who: SessionPrincipal | null, withServices = true, published: readonly UsagePreset[] = CLOUDFLARE_USAGE_PRESETS) {
  const registry = new MetricRegistry();
  declareCloudflareUsage(registry);
  const store = new MemoryUsageStore();
  const settingsStore = new MemoryUsageSettingsStore();
  const evaluator = new CachedUsageEvaluator({ registry, store, settingsStore, nowFn: () => NOW });
  const admin: UsageAdminServices = {
    evaluator, settingsStore,
    registry,
    plans: () => Promise.resolve(published.map((p) => {
      const shipped = findUsagePreset(CLOUDFLARE_USAGE_PRESETS, p.id) ?? p;
      return { ...p, limits: presetToLimits(p, registry), shippedLimits: presetToLimits(shipped, registry) };
    })),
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
  ["POST", "/api/admin/usage/preset/keep", { presetIds: ["cloudflare-workers-free"] }],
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

describe("a plan whose numbers changed", () => {
  const ADMIN = principal("admin", "all");
  const WORKERS = "cloudflare-workers-free";
  const newer = CLOUDFLARE_USAGE_PRESETS.map((p) =>
    p.id === WORKERS ? { ...p, checkedOn: "2099-01-01", limits: [{ metric: "http.requests", window: "day" as const, hardLimit: 50_000 }] } : p,
  );
  const workers = async (app: Hono<{ Bindings: Bindings }>) => {
    const response = await app.request("http://localhost/api/admin/usage");
    const body = await response.json<{ presets: { id: string; inUse: boolean; changes: unknown[] }[] }>();
    return body.presets.find((p) => p.id === WORKERS);
  };
  const post = (app: Hono<{ Bindings: Bindings }>, path: string) => app.request(`http://localhost${path}`, json("POST", { presetIds: [WORKERS] }));

  /** A station that took the shipped plan, then the published numbers moved. */
  async function changed() {
    const published = [...CLOUDFLARE_USAGE_PRESETS];
    const built = build(ADMIN, true, published);
    await post(built.app, "/api/admin/usage/preset");
    published.splice(0, published.length, ...newer);
    return { ...built, published };
  }

  it("is reported with the old and new numbers and leaves the limits alone", async () => {
    const { app, settingsStore } = await changed();
    const plan = await workers(app);
    expect(plan?.inUse).toBe(false);
    expect(plan?.changes).toContainEqual(expect.objectContaining({ kind: "stop", from: 100_000, to: 50_000 }));
    expect((await settingsStore.listLimits()).find((l) => l.metric === "http.requests")?.hardLimit).toBe(100_000);
  });

  it("stops being reported once taken, or once the admin keeps their numbers", async () => {
    const taken = await changed();
    await post(taken.app, "/api/admin/usage/preset");
    expect(await workers(taken.app)).toMatchObject({ inUse: true, changes: [] });
    const kept = await changed();
    await post(kept.app, "/api/admin/usage/preset/keep");
    expect(await workers(kept.app)).toMatchObject({ inUse: false, changes: [] });
    expect((await kept.settingsStore.listLimits()).find((l) => l.metric === "http.requests")?.hardLimit).toBe(100_000);
  });

  it("is reported to a station that took the plan before records were kept", async () => {
    const published = [...CLOUDFLARE_USAGE_PRESETS];
    const { app, settingsStore } = build(ADMIN, true, published);
    const shipped = findUsagePreset(CLOUDFLARE_USAGE_PRESETS, WORKERS);
    if (shipped === undefined) throw new Error("missing plan");
    const registry = new MetricRegistry();
    declareCloudflareUsage(registry);
    await settingsStore.saveChange({ upsertLimits: presetToLimits(shipped, registry) });
    published.splice(0, published.length, ...newer);
    expect((await workers(app))?.changes).not.toEqual([]);
  });

  it("is not reported to a station that never took the plan", async () => {
    const { app } = build(ADMIN, true, newer);
    expect((await workers(app))?.changes).toEqual([]);
  });

  it("is never offered back to the old numbers when the list can no longer be read", async () => {
    const { app, published } = await changed();
    await post(app, "/api/admin/usage/preset");
    published.splice(0, published.length, ...CLOUDFLARE_USAGE_PRESETS);
    expect(await workers(app)).toMatchObject({ inUse: true, changes: [] });
  });

  it("refuses a choice made on numbers that have moved since", async () => {
    const { app, settingsStore } = await changed();
    const response = await app.request("http://localhost/api/admin/usage/preset", json("POST", { presetIds: [WORKERS], versions: { [WORKERS]: "seen before" } }));
    expect(response.status).toBe(409);
    expect((await settingsStore.listLimits()).find((l) => l.metric === "http.requests")?.hardLimit).toBe(100_000);
  });
});
