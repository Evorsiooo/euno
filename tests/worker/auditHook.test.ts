import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../../platform/contracts";
import { registerRoutes, type RouteAudit, type RouteRuntimeDeps } from "../../worker/http/defineRoute";
import { createApiRoutes, type CleanupAdminServices, type UsageAdminServices } from "../../worker/routes";
import { TEST_HTTP_POLICY } from "./support/httpPolicy";

type Bindings = Record<string, never>;
const NOW = Date.UTC(2026, 5, 10, 12);
const admin = makePrincipal({ userId: "u1", role: "admin", channels: { kind: "all" }, issuedAtUtcMs: NOW, expiresAtUtcMs: NOW + 3_600_000 });

/** Routes that write usage and cleanup settings, with fake stores, and a spy where the audit entries arrive. */
function build(record: (principal: typeof admin, audit: RouteAudit) => Promise<void>) {
  const usage = {
    evaluator: { invalidate: vi.fn() },
    settingsStore: { saveChange: vi.fn(async () => undefined), loadPlanRecords: () => Promise.resolve({}) },
    plans: () => Promise.resolve([{ id: "known", checkedOn: "2026-12-26", limits: [], shippedLimits: [] }]),
    registry: { get: () => undefined },
  } as unknown as UsageAdminServices;
  const cleanup = { settingsStore: { save: vi.fn(async () => undefined), load: vi.fn() }, invalidate: vi.fn() } as unknown as CleanupAdminServices;
  const deps: RouteRuntimeDeps<Bindings> = {
    authenticate: () => Promise.resolve({ authenticated: true, principal: admin }),
    checkRateLimit: () => Promise.resolve({ allowed: true, remaining: 1, resetAtUtcMs: NOW }),
    recheckPrincipal: async (p) => p,
    resolveHttpPolicy: TEST_HTTP_POLICY,
    deriveActorKey: () => Promise.resolve("actor"),
    recordAudit: record,
  };
  const app = new Hono<{ Bindings: Bindings }>();
  registerRoutes(app, createApiRoutes<Bindings>({ resolveUsageAdmin: () => usage, resolveCleanupAdmin: () => cleanup }), deps);
  const send = (method: string, path: string, body: unknown) =>
    app.request(`http://localhost${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { send };
}

const DEFAULT_CLEANUP = { enabled: true, intervalSeconds: 600, batchSize: 100, maxBatchesPerRun: 5, expiryGraceSeconds: 5 };

describe("the audit line on a route", () => {
  it("names usage and cleanup changes without any value", async () => {
    const seen: RouteAudit[] = [];
    const t = build(async (_p, audit) => void seen.push(audit));
    expect((await t.send("PUT", "/api/admin/usage", {})).status).toBe(200);
    expect((await t.send("POST", "/api/admin/usage/preset", { presetIds: ["known"] })).status).toBe(200);
    expect((await t.send("PUT", "/api/admin/cleanup", DEFAULT_CLEANUP)).status).toBe(200);
    expect(seen).toEqual([
      { action: "usage.save", target: null },
      { action: "usage.preset_applied", target: "known" },
      { action: "cleanup.save", target: null },
    ]);
  });

  it("records nothing when the route refused (unknown preset)", async () => {
    const record = vi.fn(async () => undefined);
    const t = build(record);
    expect((await t.send("POST", "/api/admin/usage/preset", { presetIds: ["nope"] })).status).toBe(404);
    expect(record).not.toHaveBeenCalled();
  });

  it("gives the admin the original answer even when the sink throws or rejects", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const fail of [async () => Promise.reject(new Error("down")), () => { throw new Error("sync"); }]) {
      const t = build(fail);
      expect((await t.send("PUT", "/api/admin/usage", {})).status).toBe(200);
    }
    quiet.mockRestore();
  });
});
