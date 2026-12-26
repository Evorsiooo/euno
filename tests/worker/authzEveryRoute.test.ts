import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { makePrincipal, type SessionPrincipal } from "../../platform/contracts";
import { templateServerModule } from "../../modules/_template/server";
import { SERVER_MODULES } from "../../modules/server";
import { registerRoutes } from "../../worker/http/defineRoute";
import { createModuleRoutes } from "../../worker/modules";
import { createApiRoutes } from "../../worker/routes";
import { TEST_HTTP_POLICY } from "./support/httpPolicy";
import { makeServices } from "./support/services";

type Bindings = Record<string, never>;

// The modules that ship, and the template as a stand-in while there are none.
// All switched on: a module that is off answers "Not found" to everyone, which says nothing about its sign-in rules.
const shipped = [templateServerModule, ...SERVER_MODULES];
const services = makeServices();
await services.settings.save("modules", { enabled: shipped.map((module) => module.manifest.id) });
const modules = createModuleRoutes<Bindings>(services, shipped, () => Promise.resolve("anon:test"));
const nonPublic = [...createApiRoutes<Bindings>(), ...modules].filter((route) => route.auth.mode === "required");

/** Routes a signed-in account of any role uses on itself. */
const ANY_ACCOUNT = ["GET /api/auth/session", "POST /api/auth/change-name", "POST /api/auth/change-password"];

function account(role: SessionPrincipal["role"], channelIds: readonly string[]): SessionPrincipal {
  return makePrincipal({ userId: `user-${role}`, role, channels: { kind: "channels", channelIds }, issuedAtUtcMs: 1, expiresAtUtcMs: 2 ** 50 });
}

async function admitted(principal: SessionPrincipal, routes = nonPublic): Promise<string[]> {
  const answers = await Promise.all(routes.map(async (r) => ((await r.admits(principal, "default")) ? `${r.method} ${r.path}` : null)));
  return answers.filter((name): name is string => name !== null);
}

describe("401 and 403 over every non-public route", () => {
  it("answers 401 to a visitor who is not signed in", async () => {
    const app = new Hono<{ Bindings: Bindings }>();
    registerRoutes(app, nonPublic, {
      authenticate: async () => ({ authenticated: false, principal: null }),
      checkRateLimit: async () => ({ allowed: true, remaining: 1, resetAtUtcMs: 0 }),
      recheckPrincipal: async (p) => p,
      resolveHttpPolicy: TEST_HTTP_POLICY,
      deriveActorKey: async () => "anon",
    });
    expect(nonPublic.length).toBeGreaterThan(100);
    for (const route of nonPublic) {
      const init = route.method === "GET" ? { method: route.method } : { method: route.method, headers: { "content-type": "application/json" }, body: "{}" };
      const response = await app.request(`http://localhost${route.path}`, init);
      expect(response.status, `${route.method} ${route.path}`).toBe(401);
    }
  });

  it("lets a listener into nothing but their own account", async () => {
    expect((await admitted(account("listener", ["default"]))).sort()).toEqual(ANY_ACCOUNT);
  });

  it("keeps a DJ out of every admin route", async () => {
    const admin = nonPublic.filter((route) => route.path.startsWith("/api/admin/"));
    expect(await admitted(account("dj", ["default"]), admin)).toEqual([]);
  });

  it("keeps DJs and admins of another channel out of the studio", async () => {
    const studio = nonPublic.filter((route) => route.path.startsWith("/api/studio/"));
    expect(await admitted(account("dj", ["other"]), studio)).toEqual([]);
    expect(await admitted(account("admin", ["other"]), studio)).toEqual([]);
  });
});
