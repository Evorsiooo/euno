import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { defineRoute, registerRoutes, type ResponseCache, type RouteRuntimeDeps } from "../../worker/http/defineRoute";
import type { HttpPolicy } from "../../worker/http/httpPolicy";
import { cacheKeyOf } from "../../worker/http/routeSteps";
import { createHealthRoute } from "../../worker/routes/health";

type B = Record<string, never>;
const POLICY: HttpPolicy = { allowedOrigins: ["https://a.test", "https://b.test"], maxBodyBytes: 4_096, preflightMaxAgeSeconds: 120 };

describe("cache key of public reads", () => {
  const policy = { mode: "cacheable-read" as const, cacheControl: "public, max-age=5", cacheKeyParams: ["channelId"] };
  const key = (url: string, p: Parameters<typeof cacheKeyOf>[0] = policy) => cacheKeyOf(p, new Request(url));

  it("ignores every query parameter the route does not declare, and keeps declared ones sorted", () => {
    expect(key("https://x.test/api/health?channelId=a&junk=1")).toBe("https://x.test/api/health?channelId=a");
    expect(key("https://x.test/api/health?junk=1&channelId=a")).toBe("https://x.test/api/health?channelId=a");
    expect(key("https://x.test/api/health?r=" + Math.random())).toBe("https://x.test/api/health");
    expect(key("https://x.test/api/health?channelId=a%20b")).toBe("https://x.test/api/health?channelId=a%20b");
    expect(key("https://x.test/api/station-settings?x=1", { mode: "cacheable-read", cacheControl: "public, max-age=5" })).toBe("https://x.test/api/station-settings");
  });

  it("gives no key to uncached or non-read routes", () => {
    expect(key("https://x.test/api/clock?x=1", { mode: "cacheable-read", cacheControl: "no-store" })).toBeNull();
    expect(key("https://x.test/api/x", { mode: "coordinator", scope: "s", maxRequests: 1, windowSeconds: 1 })).toBeNull();
  });
});

describe("shared answer store for public reads", () => {
  function cached(cacheControl = "public, max-age=5", failing = false, role: string | null = null) {
    let runs = 0;
    const store = new Map<string, Response>();
    const cache: ResponseCache = {
      match: async (k) => store.get(k)?.clone() ?? null,
      put: async (k, r) => { if (failing) throw new Error("boom"); store.set(k, r); },
    };
    const route = defineRoute<B, "GET", { mode: "public" }, { channelId?: string }>({
      method: "GET", path: "/api/c", auth: { mode: "public" }, authorize: () => true,
      rateLimit: { mode: "cacheable-read", cacheControl, cacheKeyParams: ["channelId"] },
      inputSchema: z.object({ channelId: z.string().optional() }),
      handler: ({ input }) => { runs += 1; return Response.json({ ok: true, channelId: input.channelId ?? null }); },
    });
    const deps: RouteRuntimeDeps<B> = {
      authenticate: async () => (role !== null ? { authenticated: true, principal: { userId: "u", role } as never } : { authenticated: false, principal: null }),
      checkRateLimit: async () => ({ allowed: true, remaining: 1, resetAtUtcMs: Date.now() }),
      recheckPrincipal: async (p) => p, resolveHttpPolicy: async () => POLICY, deriveActorKey: async () => "k",
      responseCache: cache,
    };
    const app = new Hono<{ Bindings: B }>();
    registerRoutes(app, [route], deps);
    return { app, runs: () => runs, store };
  }

  it("runs the route once however many random query strings are added, but once per declared value", async () => {
    const t = cached();
    for (let i = 0; i < 20; i += 1) expect((await t.app.request(`http://localhost/api/c?junk=${i}`)).status).toBe(200);
    expect(t.runs()).toBe(1);
    const a = await (await t.app.request("http://localhost/api/c?channelId=a&junk=1")).json();
    expect(a).toEqual({ ok: true, channelId: "a" });
    await t.app.request("http://localhost/api/c?channelId=a&junk=2");
    expect(t.runs()).toBe(2);
  });

  it("reads anew for an admin that asks past its own copy, and never for a visitor or a listener", async () => {
    const fresh = { headers: { "cache-control": "no-cache" } };
    const admin = cached(undefined, false, "admin");
    await admin.app.request("http://localhost/api/c");
    await admin.app.request("http://localhost/api/c");
    expect(admin.runs()).toBe(1);
    await admin.app.request("http://localhost/api/c", fresh);
    expect(admin.runs()).toBe(2);
    for (const t of [cached(), cached(undefined, false, "listener")]) {
      await t.app.request("http://localhost/api/c");
      await t.app.request("http://localhost/api/c", fresh);
      expect(t.runs()).toBe(1);
    }
  });

  it("counts a miss limit only when the stored answer is missed, and refuses before the handler runs", async () => {
    let runs = 0;
    let allowed = true;
    const seen: string[] = [];
    const store = new Map<string, Response>();
    const route = defineRoute<B, "GET", { mode: "public" }, Record<string, never>>({
      method: "GET", path: "/api/m", auth: { mode: "public" }, authorize: () => true,
      rateLimit: { mode: "cacheable-read", cacheControl: "public, max-age=5", onMiss: { mode: "coordinator", scope: "m", maxRequests: 1, windowSeconds: 60 } },
      inputSchema: z.object({}),
      handler: () => { runs += 1; return Response.json({ ok: true }); },
    });
    const app = new Hono<{ Bindings: B }>();
    registerRoutes(app, [route], {
      authenticate: async () => ({ authenticated: false, principal: null }),
      checkRateLimit: async (r) => { seen.push(r.key); return { allowed, remaining: 0, resetAtUtcMs: Date.now() + 30_000 }; },
      recheckPrincipal: async (p) => p, resolveHttpPolicy: async () => POLICY, deriveActorKey: async () => "v",
      responseCache: { match: async (k) => store.get(k)?.clone() ?? null, put: async (k, r) => { store.set(k, r); } },
    });

    allowed = false;
    const refused = await app.request("http://localhost/api/m");
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(runs).toBe(0);
    expect(store.size).toBe(0);

    allowed = true;
    expect((await app.request("http://localhost/api/m")).status).toBe(200);
    allowed = false;
    for (let i = 0; i < 5; i += 1) expect((await app.request(`http://localhost/api/m?junk=${i}`)).status).toBe(200);
    expect(runs).toBe(1);
    expect(seen).toEqual(["route:m:actor:v", "route:m:actor:v"]);
  });

  it("does not store answers that forbid caching or that failed, and a failing store never fails the request", async () => {
    const none = cached("no-store");
    await none.app.request("http://localhost/api/c");
    await none.app.request("http://localhost/api/c");
    expect(none.runs()).toBe(2);
    expect(none.store.size).toBe(0);
    const bad = await cached("public, max-age=5", true).app.request("http://localhost/api/c");
    expect(bad.status).toBe(200);
  });

  it("gives each site its own CORS headers on a stored answer", async () => {
    const t = cached();
    const first = await t.app.request("http://localhost/api/c", { headers: { origin: "https://a.test" } });
    const second = await t.app.request("http://localhost/api/c", { headers: { origin: "https://b.test" } });
    expect(t.runs()).toBe(1);
    expect(first.headers.get("access-control-allow-origin")).toBe("*");
    expect(second.headers.get("access-control-allow-origin")).toBe("*");
    expect([...t.store.values()][0]?.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("the health check's stored answer", () => {
  it("is the same one whatever channel id, or anything else, the caller puts in the address", async () => {
    const route = createHealthRoute<B>();
    const keys = new Set<string>();
    const stored = new Map<string, Response>();
    const app = new Hono<{ Bindings: B }>();
    registerRoutes(app, [route], {
      authenticate: async () => ({ authenticated: false, principal: null }),
      checkRateLimit: async () => ({ allowed: true, remaining: 1, resetAtUtcMs: Date.now() }),
      recheckPrincipal: async (p) => p, resolveHttpPolicy: async () => POLICY, deriveActorKey: async () => "k",
      responseCache: { match: async (k) => { keys.add(k); return stored.get(k)?.clone() ?? null; }, put: async (k, r) => { stored.set(k, r); } },
    });
    for (const query of ["", "?channelId=a", "?channelId=b", "?channelId=not/valid!", `?channelId=${"x".repeat(500)}`, "?junk=1"]) {
      const response = await app.request(`http://localhost/api/health${query}`);
      expect(response.status).toBe(200);
      expect(await response.json()).not.toHaveProperty("channelId");
    }
    expect([...keys]).toEqual(["http://localhost/api/health"]);
  });
});
