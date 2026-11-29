import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { RateLimitRequest, SessionPrincipal } from "../../platform/contracts";
import { defineRoute, registerRoutes, type RouteRuntimeDeps } from "../../worker/http/defineRoute";
import { createApiRoutes } from "../../worker/routes";

type TestBindings = Record<string, never>;

function makePrincipal(
  role: SessionPrincipal["role"],
  allowedChannelIds: readonly string[] = ["default"],
): SessionPrincipal {
  return {
    userId: `user-${role}`,
    role,
    allowedChannelIds,
    issuedAtUtcMs: 1_700_000_000_000,
    expiresAtUtcMs: 1_700_003_600_000,
  };
}

function buildTestApp(options: {
  principal?: SessionPrincipal | null;
  allowRateLimit?: boolean;
  rateLimitResetMs?: number;
  seenRateLimits?: RateLimitRequest[];
} = {}) {
  const deps: RouteRuntimeDeps<TestBindings> = {
    authenticate: async () => ({
      authenticated: options.principal !== null && options.principal !== undefined,
      principal: options.principal ?? null,
    }),
    checkRateLimit: async (req) => {
      options.seenRateLimits?.push(req);
      return {
        allowed: options.allowRateLimit ?? true,
        remaining: options.allowRateLimit === false ? 0 : req.maxRequests - 1,
        resetAtUtcMs: options.rateLimitResetMs ?? Date.now() + req.windowSeconds * 1_000,
      };
    },
    deriveActorKey: async (_req, principal) =>
      principal ? `user:${principal.userId}` : "anon:test",
  };

  const app = new Hono<{ Bindings: TestBindings }>();
  const routes = createApiRoutes<TestBindings>();
  registerRoutes(app, routes, deps);
  return { app, routes };
}

describe("worker/http/defineRoute AuthZ matrix & security guards", () => {
  it("enforces 401 and 403 with sanitized error envelopes across every non-public route", async () => {
    const routes = createApiRoutes<TestBindings>();
    const protectedRoutes = routes.filter((route) => route.auth.mode === "required");
    expect(protectedRoutes.length).toBeGreaterThan(0);

    for (const route of protectedRoutes) {
      const unauthApp = buildTestApp({ principal: null }).app;
      const unauthRes = await unauthApp.request(`http://localhost${route.path}`, {
        method: route.method,
      });
      expect(unauthRes.status).toBe(401);
      expect(unauthRes.headers.get("content-type")).toBe("application/json; charset=utf-8");
      await expect(unauthRes.json()).resolves.toEqual({
        ok: false,
        error: { code: "UNAUTHORIZED", message: "Authentication required" },
      });

      const listenerApp = buildTestApp({ principal: makePrincipal("listener") }).app;
      const listenerRes = await listenerApp.request(`http://localhost${route.path}`, {
        method: route.method,
      });
      expect(listenerRes.status).toBe(403);
      await expect(listenerRes.json()).resolves.toEqual({
        ok: false,
        error: { code: "FORBIDDEN", message: "Insufficient permissions" },
      });

      const djApp = buildTestApp({ principal: makePrincipal("dj") }).app;
      const djRes = await djApp.request(`http://localhost${route.path}`, {
        method: route.method,
      });
      expect(djRes.status).toBe(403);

      const wrongChannelAdminApp = buildTestApp({
        principal: makePrincipal("admin", ["other-channel"]),
      }).app;
      const wrongChannelRes = await wrongChannelAdminApp.request(
        `http://localhost${route.path}?channelId=default`,
        { method: route.method },
      );
      expect(wrongChannelRes.status).toBe(403);

      const seenRateLimits: RateLimitRequest[] = [];
      const adminApp = buildTestApp({
        principal: makePrincipal("admin", ["default"]),
        seenRateLimits,
      }).app;
      const adminRes = await adminApp.request(`http://localhost${route.path}?channelId=default`, {
        method: route.method,
      });
      expect(adminRes.status).toBe(200);
      expect(seenRateLimits[0]?.key).toBe("route:admin.ping:actor:user:user-admin");
    }
  });

  it("handles cacheable-read headers cleanly without invoking coordinator rate limiter", async () => {
    const seenRateLimits: RateLimitRequest[] = [];
    const { app } = buildTestApp({ principal: null, seenRateLimits });

    const okRes = await app.request("http://localhost/api/health?channelId=main-1");
    expect(okRes.status).toBe(200);
    expect(seenRateLimits).toHaveLength(0);
    expect(okRes.headers.get("cache-control")).toBe(
      "public, max-age=5, stale-while-revalidate=10",
    );
    await expect(okRes.json()).resolves.toMatchObject({
      ok: true,
      channelId: "main-1",
    });

    const badRes = await app.request("http://localhost/api/health?channelId=invalid/chars!");
    expect(badRes.status).toBe(400);
    await expect(badRes.json()).resolves.toEqual({
      ok: false,
      error: { code: "INVALID_INPUT", message: "Invalid request parameters" },
    });

    // Preserve explicit cache-control or non-OK status on cacheable-read routes
    const customCacheApp = new Hono<{ Bindings: TestBindings }>();
    const customRoute = defineRoute<TestBindings, "GET", { mode: "public" }, { fail?: string }>({
      method: "GET",
      path: "/api/custom-cache",
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: { mode: "cacheable-read", cacheControl: "public, max-age=60" },
      inputSchema: z.object({ fail: z.string().optional() }),
      handler: ({ input }) =>
        input.fail === "1"
          ? new Response("nope", { status: 404 })
          : new Response("ok", { status: 200, headers: { "cache-control": "no-store" } }),
    });
    registerRoutes(customCacheApp, [customRoute], {
      authenticate: async () => ({ authenticated: false, principal: null }),
      checkRateLimit: async () => ({ allowed: true, remaining: 1, resetAtUtcMs: Date.now() }),
      deriveActorKey: async () => "anon",
    });
    const customOk = await customCacheApp.request("http://localhost/api/custom-cache");
    expect(customOk.headers.get("cache-control")).toBe("no-store");
    const customFail = await customCacheApp.request("http://localhost/api/custom-cache?fail=1");
    expect(customFail.status).toBe(404);
    expect(customFail.headers.get("cache-control")).toBeNull();
  });

  it("returns 429 with accurate retry-after when coordinator rate limit is exhausted", async () => {
    const { app } = buildTestApp({
      principal: makePrincipal("admin", ["*"]),
      allowRateLimit: false,
      rateLimitResetMs: Date.now() + 5_000,
    });
    const res = await app.request("http://localhost/api/admin/ping");
    expect(res.status).toBe(429);
    const retryAfter = Number(res.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThanOrEqual(4);
    expect(retryAfter).toBeLessThanOrEqual(6);
    await expect(res.json()).resolves.toEqual({
      ok: false,
      error: { code: "RATE_LIMITED", message: "Too many requests" },
    });
  });

  it("parses DELETE query params, handles non-JSON bodies, and sanitizes 500 errors", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const postRoute = defineRoute<TestBindings, "POST", { mode: "required" }, { count?: number }>({
        method: "POST",
        path: "/api/test-boom",
        auth: { mode: "required" },
        authorize: () => true,
        rateLimit: { mode: "coordinator", scope: "test.boom", maxRequests: 10, windowSeconds: 60 },
        inputSchema: z.object({ count: z.number().int().positive().optional() }),
        handler: ({ input }) => {
          if (input.count === 1) {
            throw new Error("internal_secret_dsn_leak");
          }
          return Response.json({ ok: true, count: input.count ?? 0 });
        },
      });

      const deleteRoute = defineRoute<TestBindings, "DELETE", { mode: "required" }, { id: string }>({
        method: "DELETE",
        path: "/api/test-item",
        auth: { mode: "required" },
        authorize: () => true,
        rateLimit: { mode: "coordinator", scope: "test.del", maxRequests: 10, windowSeconds: 60 },
        inputSchema: z.object({ id: z.string().min(1) }),
        handler: ({ input }) => Response.json({ deleted: input.id }),
      });

      const app = new Hono<{ Bindings: TestBindings }>();
      registerRoutes(app, [postRoute, deleteRoute], {
        authenticate: async () => ({
          authenticated: true,
          principal: makePrincipal("admin", ["*"]),
        }),
        checkRateLimit: async () => ({
          allowed: true,
          remaining: 9,
          resetAtUtcMs: Date.now() + 60_000,
        }),
        deriveActorKey: async () => "user:test",
      });

      // DELETE query string parsing
      const delRes = await app.request("http://localhost/api/test-item?id=track-42", {
        method: "DELETE",
      });
      expect(delRes.status).toBe(200);
      await expect(delRes.json()).resolves.toEqual({ deleted: "track-42" });

      // Empty non-JSON body falls back cleanly to empty object `{}`
      const emptyPlainRes = await app.request("http://localhost/api/test-boom", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "",
      });
      expect(emptyPlainRes.status).toBe(200);
      await expect(emptyPlainRes.json()).resolves.toEqual({ ok: true, count: 0 });

      // Non-empty non-JSON body must fail closed with 415 Unsupported Media Type
      const unsupportedRes = await app.request("http://localhost/api/test-boom", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "count=1",
      });
      expect(unsupportedRes.status).toBe(415);
      await expect(unsupportedRes.json()).resolves.toEqual({
        ok: false,
        error: { code: "UNSUPPORTED_MEDIA_TYPE", message: "Content-Type must be application/json" },
      });

      const badJsonRes = await app.request("http://localhost/api/test-boom", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{not-json",
      });
      expect(badJsonRes.status).toBe(400);
      await expect(badJsonRes.json()).resolves.toEqual({
        ok: false,
        error: { code: "INVALID_INPUT", message: "Malformed JSON request body" },
      });

      const boomRes = await app.request("http://localhost/api/test-boom", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ count: 1 }),
      });
      expect(boomRes.status).toBe(500);
      await expect(boomRes.json()).resolves.toEqual({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred" },
      });
      expect(consoleSpy).toHaveBeenCalledWith(
        JSON.stringify({
          event: "route_dispatch_error",
          method: "POST",
          path: "/api/test-boom",
          error: "internal_secret_dsn_leak",
        }),
      );
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it("rejects duplicate route registration", () => {
    const app = new Hono<{ Bindings: TestBindings }>();
    const routes = createApiRoutes<TestBindings>();
    expect(() =>
      registerRoutes(app, [...routes, ...routes], {
        authenticate: async () => ({ authenticated: false, principal: null }),
        checkRateLimit: async () => ({ allowed: true, remaining: 1, resetAtUtcMs: Date.now() }),
        deriveActorKey: async () => "anon",
      }),
    ).toThrow(/Duplicate route registration/);
  });

  it("isolates __proto__ and constructor query keys via null-prototype map", async () => {
    let seenProto: unknown = "unset";
    let seenHasOwnProto = false;
    const inspectRoute = defineRoute<TestBindings, "GET", { mode: "public" }, Record<string, string>>({
      method: "GET",
      path: "/api/query-inspect",
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: { mode: "cacheable-read", cacheControl: "no-store" },
      inputSchema: z.custom<Record<string, string>>(
        (val): val is Record<string, string> => typeof val === "object" && val !== null,
      ),
      handler: ({ input }) => {
        seenProto = Object.getPrototypeOf(input);
        seenHasOwnProto = Object.hasOwn(input, "__proto__");
        return Response.json({ hasChannel: input.channelId === "main-1" });
      },
    });

    const app = new Hono<{ Bindings: TestBindings }>();
    registerRoutes(app, [inspectRoute], {
      authenticate: async () => ({ authenticated: false, principal: null }),
      checkRateLimit: async () => ({ allowed: true, remaining: 1, resetAtUtcMs: Date.now() }),
      deriveActorKey: async () => "anon",
    });

    const res = await app.request(
      "http://localhost/api/query-inspect?__proto__=polluted&constructor=evil&channelId=main-1",
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ hasChannel: true });
    expect(seenProto).toBeNull();
    expect(seenHasOwnProto).toBe(true);
    expect(Reflect.get(Object.prototype, "polluted")).toBeUndefined();
    expect(Reflect.get({}, "polluted")).toBeUndefined();
  });
});
