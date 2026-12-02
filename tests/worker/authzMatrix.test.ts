import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("cloudflare:workers", () => ({
  DurableObject: class DurableObject<TEnv = unknown> {
    constructor(protected readonly ctx: DurableObjectState, protected readonly env: TEnv) {}
  },
}));

import { AuthConfigError, WebCryptoAuthProvider } from "../../platform/adapters/auth";
import { LocalCoordinator } from "../../platform/adapters/local";
import { CLOUDFLARE_FREE_TIER_QUOTA_LIMITS, evaluateQuotaBudget } from "../../platform/adapters/quota";
import type { RateLimitRequest, SessionPrincipal } from "../../platform/contracts";
import { assertAuthSecretsConfigured, createWorkerApp, createWorkerRuntimeDeps, type ChannelCoordinator } from "../../worker";
import { defineRoute, registerRoutes, type RegisteredRoute, type RouteRuntimeDeps } from "../../worker/http/defineRoute";
import { createApiRoutes } from "../../worker/routes";

type TestBindings = Record<string, never>;
const STRONG_SESSION_SECRET = "euno-session-secret-0123456789abcdef";
const STRONG_SSO_SECRET = "euno-cross-origin-sso-0123456789abcdef";
const NOOP_RATE_LIMIT = async () => ({ allowed: true, remaining: 1, resetAtUtcMs: Date.now() });
const UNAUTH_FN = async () => ({ authenticated: false, principal: null });

function makePrincipal(role: SessionPrincipal["role"], allowedChannelIds: readonly string[] = ["default"], userId = `user-${role}`): SessionPrincipal {
  return { userId, role, allowedChannelIds, issuedAtUtcMs: 1_700_000_000_000, expiresAtUtcMs: 1_700_003_600_000 };
}

function makeTestEnv(vars: Record<string, string> = {}): Env {
  const base: Env = {
    DB: {} as D1Database, MEDIA_PRIMARY: {} as R2Bucket,
    COORDINATOR: {} as DurableObjectNamespace<ChannelCoordinator>,
    ASSETS: { fetch: async () => new Response("ok") } as unknown as Fetcher,
  };
  return Object.assign(base, vars);
}

function buildTestApp(options: {
  principal?: SessionPrincipal | null; allowRateLimit?: boolean; rateLimitResetMs?: number;
  seenRateLimits?: RateLimitRequest[]; coordinator?: LocalCoordinator; omitServices?: boolean;
} = {}) {
  const coordinator = options.coordinator ?? new LocalCoordinator();
  const deps: RouteRuntimeDeps<TestBindings> = {
    authenticate: async () => ({ authenticated: options.principal != null, principal: options.principal ?? null }),
    checkRateLimit: async (req) => {
      options.seenRateLimits?.push(req);
      if (options.allowRateLimit === false) return { allowed: false, remaining: 0, resetAtUtcMs: options.rateLimitResetMs ?? Date.now() + req.windowSeconds * 1_000 };
      return coordinator.checkAndIncrementRateLimit(req);
    },
    deriveActorKey: async (_req, principal) => (principal ? `user:${principal.userId}` : "anon:test"),
  };
  const app = new Hono<{ Bindings: TestBindings }>();
  const routes = options.omitServices
    ? createApiRoutes<TestBindings>()
    : createApiRoutes<TestBindings>({
        resolveCoordinator: () => coordinator, resolveQuotaAccountant: () => coordinator,
        evaluateQuota: (snapshot) => evaluateQuotaBudget(CLOUDFLARE_FREE_TIER_QUOTA_LIMITS, snapshot),
      });
  registerRoutes(app, routes, deps);
  return { app, routes, coordinator };
}

async function sendRouteRequest(app: Hono<{ Bindings: TestBindings }>, route: RegisteredRoute<TestBindings>, channelId = "default"): Promise<Response> {
  if (route.method === "GET") return app.request(`http://localhost${route.path}?channelId=${encodeURIComponent(channelId)}`, { method: "GET" });
  const payload = route.path === "/api/studio/lease/release" ? { channelId } : { channelId, ttlSeconds: 30 };
  return app.request(`http://localhost${route.path}`, { method: route.method, headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
}

async function expectError(res: Response, status: number, code: string, message?: string) {
  expect(res.status).toBe(status);
  expect(res.headers.get("content-type")).toContain("application/json");
  const body = await res.json<{ ok: boolean; error: { code: string; message?: string } }>();
  expect(body.ok).toBe(false);
  expect(body.error.code).toBe(code);
  if (message !== undefined) expect(body.error.message).toBe(message);
}

async function verifyProtectedRoute(
  route: RegisteredRoute<TestBindings>,
  adminCoordinator: LocalCoordinator,
  djCoordinator: LocalCoordinator,
) {
  const unauthRes = await sendRouteRequest(buildTestApp({ principal: null }).app, route);
  expect(unauthRes.headers.get("content-type")).toBe("application/json; charset=utf-8");
  await expectError(unauthRes, 401, "UNAUTHORIZED", "Authentication required");
  await expectError(await sendRouteRequest(buildTestApp({ principal: makePrincipal("listener") }).app, route), 403, "FORBIDDEN", "Insufficient permissions");
  const isStudioRoute = route.path.startsWith("/api/studio/");
  if (!isStudioRoute) {
    await expectError(await sendRouteRequest(buildTestApp({ principal: makePrincipal("dj") }).app, route), 403, "FORBIDDEN");
  }
  for (const role of ["admin", "dj"] as const) {
    await expectError(await sendRouteRequest(buildTestApp({ principal: makePrincipal(role, ["other-channel"]) }).app, route, "default"), 403, "FORBIDDEN");
  }
  const scope = route.rateLimit.mode === "coordinator" ? route.rateLimit.scope : "";
  const adminSeen: RateLimitRequest[] = [];
  const adminOk = await sendRouteRequest(buildTestApp({ principal: makePrincipal("admin", ["default"]), seenRateLimits: adminSeen, coordinator: adminCoordinator }).app, route);
  expect(adminOk.status).toBe(200);
  expect(adminSeen[0]?.key).toBe(`route:${scope}:actor:user:user-admin`);
  if (isStudioRoute) {
    const djSeen: RateLimitRequest[] = [];
    const djOk = await sendRouteRequest(buildTestApp({ principal: makePrincipal("dj", ["default"]), seenRateLimits: djSeen, coordinator: djCoordinator }).app, route);
    expect(djOk.status).toBe(200);
    expect(djSeen[0]?.key).toBe(`route:${scope}:actor:user:user-dj`);
  }
}

describe("worker/http/defineRoute AuthZ matrix & security guards", () => {
  it("enforces 401, 403, and 200 across every non-public route with real contracts", async () => {
    const protectedRoutes = createApiRoutes<TestBindings>().filter((route) => route.auth.mode === "required");
    expect(protectedRoutes.map((route) => `${route.method} ${route.path}`)).toEqual([
      "GET /api/admin/ping", "GET /api/admin/quota",
      "POST /api/studio/lease/acquire", "POST /api/studio/lease/renew", "POST /api/studio/lease/release",
    ]);
    const adminCoordinator = new LocalCoordinator();
    const djCoordinator = new LocalCoordinator();
    for (const route of protectedRoutes) {
      await verifyProtectedRoute(route, adminCoordinator, djCoordinator);
    }
  });

  it("handles cacheable-read headers cleanly without invoking coordinator rate limiter", async () => {
    const seenRateLimits: RateLimitRequest[] = [];
    const { app } = buildTestApp({ principal: null, seenRateLimits });
    const okRes = await app.request("http://localhost/api/health?channelId=main-1");
    expect(okRes.status).toBe(200);
    expect(seenRateLimits).toHaveLength(0);
    expect(okRes.headers.get("cache-control")).toBe("public, max-age=5, stale-while-revalidate=10");
    await expect(okRes.json()).resolves.toMatchObject({ ok: true, channelId: "main-1" });
    await expectError(await app.request("http://localhost/api/health?channelId=invalid/chars!"), 400, "INVALID_INPUT", "Invalid request parameters");

    const customCacheApp = new Hono<{ Bindings: TestBindings }>();
    const customRoute = defineRoute<TestBindings, "GET", { mode: "public" }, { fail?: string }>({
      method: "GET", path: "/api/custom-cache", auth: { mode: "public" }, authorize: () => true,
      rateLimit: { mode: "cacheable-read", cacheControl: "public, max-age=60" },
      inputSchema: z.object({ fail: z.string().optional() }),
      handler: ({ input }) =>
        input.fail === "1" ? new Response("nope", { status: 404 }) : new Response("ok", { status: 200, headers: { "cache-control": "no-store" } }),
    });
    registerRoutes(customCacheApp, [customRoute], { authenticate: UNAUTH_FN, checkRateLimit: NOOP_RATE_LIMIT, deriveActorKey: async () => "anon" });
    expect((await customCacheApp.request("http://localhost/api/custom-cache")).headers.get("cache-control")).toBe("no-store");
    const customFail = await customCacheApp.request("http://localhost/api/custom-cache?fail=1");
    expect(customFail.status).toBe(404);
    expect(customFail.headers.get("cache-control")).toBeNull();
  });

  it("serves GET /api/clock uncached without rate limiting and validates channelId", async () => {
    const seenRateLimits: RateLimitRequest[] = [];
    const { app } = buildTestApp({ principal: null, seenRateLimits });
    const clockRes = await app.request("http://localhost/api/clock?channelId=studio-1");
    expect(clockRes.status).toBe(200);
    expect(clockRes.headers.get("cache-control")).toBe("no-store");
    expect(seenRateLimits).toHaveLength(0);
    const body = await clockRes.json<{ ok: boolean; channelId: string; serverTimeUtcMs: number }>();
    expect(body.ok).toBe(true);
    expect(body.channelId).toBe("studio-1");
    expect(Number.isFinite(body.serverTimeUtcMs)).toBe(true);
    await expectError(await app.request("http://localhost/api/clock?channelId=bad/id!"), 400, "INVALID_INPUT");
  });

  it("enforces server-derived holderId, cross-DJ isolation, admin force release, and ttlSeconds bounds", async () => {
    const coordinator = new LocalCoordinator();
    const postAs = (principal: SessionPrincipal, path: string, body: unknown) =>
      buildTestApp({ principal, coordinator }).app.request(`http://localhost${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const djA = makePrincipal("dj", ["studio-1"], "dj-a");
    const djB = makePrincipal("dj", ["studio-1"], "dj-b");
    const admin = makePrincipal("admin", ["*"]);

    const acqA = await postAs(djA, "/api/studio/lease/acquire", { channelId: "studio-1", holderId: "spoofed", ttlSeconds: 30 });
    expect(acqA.status).toBe(200);
    await expect(acqA.json()).resolves.toMatchObject({ ok: true, lease: { acquired: true, currentHolderId: "dj-a" } });

    const acqB = await postAs(djB, "/api/studio/lease/acquire", { channelId: "studio-1", ttlSeconds: 30 });
    expect(acqB.status).toBe(409);
    const acqBBody = await acqB.json<{ ok: boolean; error: { code: string }; lease: Record<string, unknown> }>();
    expect(acqBBody).toMatchObject({ ok: false, error: { code: "LEASE_CONFLICT" }, lease: { acquired: false } });
    expect("currentHolderId" in acqBBody.lease).toBe(false);

    const acqAdminConflict = await postAs(admin, "/api/studio/lease/acquire", { channelId: "studio-1", ttlSeconds: 30 });
    expect(acqAdminConflict.status).toBe(409);
    await expect(acqAdminConflict.json()).resolves.toMatchObject({ lease: { acquired: false, currentHolderId: "dj-a" } });

    await expectError(await postAs(djB, "/api/studio/lease/renew", { channelId: "studio-1", ttlSeconds: 60 }), 409, "LEASE_CONFLICT");
    await expectError(await postAs(djB, "/api/studio/lease/release", { channelId: "studio-1" }), 409, "LEASE_CONFLICT");
    await expectError(await postAs(djB, "/api/studio/lease/release", { channelId: "studio-1", force: true }), 403, "FORBIDDEN");

    const renewA = await postAs(djA, "/api/studio/lease/renew", { channelId: "studio-1", ttlSeconds: 60 });
    expect(renewA.status).toBe(200);
    await expect(renewA.json()).resolves.toMatchObject({ ok: true, lease: { acquired: true, currentHolderId: "dj-a" } });

    const adminForce = await postAs(admin, "/api/studio/lease/release", { channelId: "studio-1", force: true });
    expect(adminForce.status).toBe(200);
    await expect(adminForce.json()).resolves.toEqual({ ok: true, channelId: "studio-1", released: true });

    const adminForceEmpty = await postAs(admin, "/api/studio/lease/release", { channelId: "studio-1", force: true });
    expect(adminForceEmpty.status).toBe(200);
    await expect(adminForceEmpty.json()).resolves.toEqual({ ok: true, channelId: "studio-1", released: false });

    const acqBAfter = await postAs(djB, "/api/studio/lease/acquire", { channelId: "studio-1", ttlSeconds: 30 });
    expect(acqBAfter.status).toBe(200);
    await expect(acqBAfter.json()).resolves.toMatchObject({ ok: true, lease: { acquired: true, currentHolderId: "dj-b" } });
    const relB = await postAs(djB, "/api/studio/lease/release", { channelId: "studio-1" });
    expect(relB.status).toBe(200);
    await expect(relB.json()).resolves.toEqual({ ok: true, channelId: "studio-1", released: true });

    await expectError(await postAs(djB, "/api/studio/lease/acquire", { channelId: "studio-1", ttlSeconds: 4 }), 400, "INVALID_INPUT");
    await expectError(await postAs(djB, "/api/studio/lease/renew", { channelId: "studio-1", ttlSeconds: 301 }), 400, "INVALID_INPUT");
  });

  it("returns quota snapshot and decision from GET /api/admin/quota and 503 when unconfigured", async () => {
    const coordinator = new LocalCoordinator();
    await coordinator.recordUsage("do_requests", 12_500);
    const { app } = buildTestApp({ principal: makePrincipal("admin", ["default"]), coordinator });

    const okRes = await app.request("http://localhost/api/admin/quota?channelId=default");
    expect(okRes.status).toBe(200);
    const body = await okRes.json<{ ok: boolean; channelId: string; snapshot: { counts: { do_requests: number } }; decision: { state: string; allowed: boolean }; serverTimeUtcMs: number }>();
    expect(body).toMatchObject({ ok: true, channelId: "default", snapshot: { counts: { do_requests: 12_500 } }, decision: { state: "normal", allowed: true } });
    expect(Number.isFinite(body.serverTimeUtcMs)).toBe(true);

    const unconfigured = buildTestApp({ principal: makePrincipal("admin", ["default"]), omitServices: true }).app;
    await expectError(await unconfigured.request("http://localhost/api/admin/quota?channelId=default"), 503, "SERVICE_UNAVAILABLE", "Quota accountant unavailable");
  });

  it("validates auth secrets fail-fast and authenticates valid HttpOnly session cookies", async () => {
    expect(() => assertAuthSecretsConfigured(makeTestEnv({}))).toThrow(AuthConfigError);
    expect(() => assertAuthSecretsConfigured(makeTestEnv({ SESSION_SECRET: "too-short" }))).toThrow(AuthConfigError);
    expect(() => assertAuthSecretsConfigured(makeTestEnv({ SESSION_SECRET: STRONG_SESSION_SECRET, CROSS_ORIGIN_SSO_SECRET: "short-sso" }))).toThrow(AuthConfigError);
    expect(() => assertAuthSecretsConfigured(makeTestEnv({ SESSION_SECRET: STRONG_SESSION_SECRET, CROSS_ORIGIN_SSO_SECRET: STRONG_SSO_SECRET }))).not.toThrow();

    const deps = createWorkerRuntimeDeps();
    const provider = new WebCryptoAuthProvider({
      session: { cookieName: "euno_session", sessionSecret: STRONG_SESSION_SECRET, ttlSeconds: 86_400, secure: true, sameSite: "Lax", path: "/" },
    });
    const setCookie = await provider.issueSessionCookie({ userId: "dj-1", role: "dj", allowedChannelIds: ["studio-1"] });
    const cookiePair = setCookie.split(";")[0] ?? "";

    expect(await deps.authenticate(new Request("https://euno.test/api/studio/lease/acquire", { headers: { cookie: cookiePair } }), makeTestEnv({}))).toEqual({ authenticated: false, principal: null });
    const validAuth = await deps.authenticate(new Request("https://euno.test/api/studio/lease/acquire", { headers: { cookie: cookiePair } }), makeTestEnv({ SESSION_SECRET: STRONG_SESSION_SECRET }));
    expect(validAuth.authenticated).toBe(true);
    expect(validAuth.principal).toMatchObject({ userId: "dj-1", role: "dj", allowedChannelIds: ["studio-1"] });

    // CROSS_ORIGIN_SSO_SECRET without SESSION_SECRET fails closed without 500 on public routes.
    const workerApp = createWorkerApp(deps);
    const ssoOnlyEnv = makeTestEnv({ CROSS_ORIGIN_SSO_SECRET: STRONG_SSO_SECRET });
    const publicHealth = await workerApp.request("https://euno.test/api/health", {}, ssoOnlyEnv);
    expect(publicHealth.status).toBe(200);
    await expectError(await workerApp.request("https://euno.test/api/admin/ping", {}, ssoOnlyEnv), 401, "UNAUTHORIZED");
  });

  it("returns 429 with accurate retry-after when coordinator rate limit is exhausted", async () => {
    const { app } = buildTestApp({ principal: makePrincipal("admin", ["*"]), allowRateLimit: false, rateLimitResetMs: Date.now() + 5_000 });
    const res = await app.request("http://localhost/api/admin/ping");
    await expectError(res, 429, "RATE_LIMITED", "Too many requests");
    const retryAfter = Number(res.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThanOrEqual(4);
    expect(retryAfter).toBeLessThanOrEqual(6);
  });

  it("parses DELETE query params, handles non-JSON bodies, and sanitizes 500 errors", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const postRoute = defineRoute<TestBindings, "POST", { mode: "required" }, { count?: number }>({
        method: "POST", path: "/api/test-boom", auth: { mode: "required" }, authorize: () => true,
        rateLimit: { mode: "coordinator", scope: "test.boom", maxRequests: 10, windowSeconds: 60 },
        inputSchema: z.object({ count: z.number().int().positive().optional() }),
        handler: ({ input }) => {
          if (input.count === 1) throw new Error("internal_secret_dsn_leak");
          return Response.json({ ok: true, count: input.count ?? 0 });
        },
      });
      const deleteRoute = defineRoute<TestBindings, "DELETE", { mode: "required" }, { id: string }>({
        method: "DELETE", path: "/api/test-item", auth: { mode: "required" }, authorize: () => true,
        rateLimit: { mode: "coordinator", scope: "test.del", maxRequests: 10, windowSeconds: 60 },
        inputSchema: z.object({ id: z.string().min(1) }),
        handler: ({ input }) => Response.json({ deleted: input.id }),
      });
      const app = new Hono<{ Bindings: TestBindings }>();
      registerRoutes(app, [postRoute, deleteRoute], {
        authenticate: async () => ({ authenticated: true, principal: makePrincipal("admin", ["*"]) }),
        checkRateLimit: NOOP_RATE_LIMIT, deriveActorKey: async () => "user:test",
      });

      const delRes = await app.request("http://localhost/api/test-item?id=track-42", { method: "DELETE" });
      expect(delRes.status).toBe(200);
      await expect(delRes.json()).resolves.toEqual({ deleted: "track-42" });

      const emptyPlainRes = await app.request("http://localhost/api/test-boom", { method: "POST", headers: { "content-type": "text/plain" }, body: "" });
      expect(emptyPlainRes.status).toBe(200);
      await expect(emptyPlainRes.json()).resolves.toEqual({ ok: true, count: 0 });

      await expectError(await app.request("http://localhost/api/test-boom", { method: "POST", headers: { "content-type": "text/plain" }, body: "count=1" }), 415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json");
      await expectError(await app.request("http://localhost/api/test-boom", { method: "POST", headers: { "content-type": "application/json" }, body: "{not-json" }), 400, "INVALID_INPUT", "Malformed JSON request body");
      await expectError(await app.request("http://localhost/api/test-boom", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ count: 1 }) }), 500, "INTERNAL_ERROR", "An unexpected error occurred");
      expect(consoleSpy).toHaveBeenCalledWith(JSON.stringify({ event: "route_dispatch_error", method: "POST", path: "/api/test-boom", error: "internal_secret_dsn_leak" }));
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it("rejects duplicate route registration and isolates __proto__ query keys", async () => {
    const dupApp = new Hono<{ Bindings: TestBindings }>();
    const routes = createApiRoutes<TestBindings>();
    expect(() => registerRoutes(dupApp, [...routes, ...routes], { authenticate: UNAUTH_FN, checkRateLimit: NOOP_RATE_LIMIT, deriveActorKey: async () => "anon" })).toThrow(/Duplicate route registration/);

    let seenProto: unknown = "unset";
    let seenHasOwnProto = false;
    const inspectRoute = defineRoute<TestBindings, "GET", { mode: "public" }, Record<string, string>>({
      method: "GET", path: "/api/query-inspect", auth: { mode: "public" }, authorize: () => true,
      rateLimit: { mode: "cacheable-read", cacheControl: "no-store" },
      inputSchema: z.custom<Record<string, string>>((val): val is Record<string, string> => typeof val === "object" && val !== null),
      handler: ({ input }) => {
        seenProto = Object.getPrototypeOf(input);
        seenHasOwnProto = Object.hasOwn(input, "__proto__");
        return Response.json({ hasChannel: input.channelId === "main-1" });
      },
    });
    const app = new Hono<{ Bindings: TestBindings }>();
    registerRoutes(app, [inspectRoute], { authenticate: UNAUTH_FN, checkRateLimit: NOOP_RATE_LIMIT, deriveActorKey: async () => "anon" });

    const res = await app.request("http://localhost/api/query-inspect?__proto__=polluted&constructor=evil&channelId=main-1");
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ hasChannel: true });
    expect(seenProto).toBeNull();
    expect(seenHasOwnProto).toBe(true);
    expect(Reflect.get(Object.prototype, "polluted")).toBeUndefined();
    expect(Reflect.get({}, "polluted")).toBeUndefined();
  });
});
