import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { makePrincipal, type SessionPrincipal } from "../../platform/contracts";
import { createRuntimeDeps } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { registerRoutes } from "../../worker/http/defineRoute";
import { createApiRoutes } from "../../worker/routes";
import { makeServices } from "./support/services";

const who = (role: SessionPrincipal["role"], channels: SessionPrincipal["channels"] = { kind: "all" }) =>
  makePrincipal({ userId: `u-${role}`, role, channels, issuedAtUtcMs: 0, expiresAtUtcMs: Number.MAX_SAFE_INTEGER });

function get(principal: SessionPrincipal | null) {
  let checks = 0;
  const app = new Hono<{ Bindings: Record<string, never> }>();
  const deps = {
    ...createRuntimeDeps(makeServices(), parseAppConfig({})),
    authenticate: () => Promise.resolve({ authenticated: principal !== null, principal }),
    recheckPrincipal: (p: SessionPrincipal) => Promise.resolve(p),
    checkRateLimit: () => Promise.resolve({ allowed: true, remaining: 1, resetAtUtcMs: 0 }),
    deriveActorKey: () => Promise.resolve("actor"),
  };
  const routes = createApiRoutes<Record<string, never>>({
    resolveUpdates: () => ({
      check: () => {
        checks += 1;
        return Promise.resolve({ enabled: true, current: "1.0.0", status: "ok" as const, update: null, guideUrl: null });
      },
    }),
  });
  registerRoutes(app, routes, deps);
  return { response: app.request("/api/admin/updates"), checks: () => checks };
}

describe("GET /api/admin/updates", () => {
  it("answers site admins only, never stored, and nobody else can cause the check", async () => {
    for (const [principal, status] of [[null, 401], [who("listener"), 403], [who("dj"), 403]] as const) {
      const t = get(principal);
      expect((await t.response).status).toBe(status);
      expect(t.checks()).toBe(0);
    }
    const t = get(who("admin"));
    const res = await t.response;
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ ok: true, status: "ok", current: "1.0.0" });
  });
});
