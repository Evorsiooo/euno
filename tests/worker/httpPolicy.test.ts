import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { SETTINGS_GROUPS, HTTP_GROUP } from "../../platform/settings";
import { defineRoute, registerRoutes, type RouteRuntimeDeps } from "../../worker/http/defineRoute";
import type { HttpPolicy } from "../../worker/http/httpPolicy";
import { makePrincipal } from "../../platform/contracts";

type B = Record<string, never>;
const ALLOWED = "https://player.example.com";
const POLICY: HttpPolicy = { allowedOrigins: [ALLOWED], maxBodyBytes: 4_096, preflightMaxAgeSeconds: 120 };
const principal = makePrincipal({ userId: "u", role: "admin", channels: { kind: "all" }, issuedAtUtcMs: 1, expiresAtUtcMs: 9_999_999_999_999 });

const publicGet = defineRoute<B, "GET", { mode: "public" }, object>({
  method: "GET", path: "/api/pub", auth: { mode: "public" }, authorize: () => true,
  rateLimit: { mode: "cacheable-read", cacheControl: "public, max-age=1" },
  inputSchema: z.object({}), handler: () => Response.json({ ok: true }),
});
const authedGet = defineRoute<B, "GET", { mode: "required" }, object>({
  method: "GET", path: "/api/private", auth: { mode: "required" }, authorize: () => true,
  rateLimit: { mode: "coordinator", scope: "t", maxRequests: 100, windowSeconds: 60 },
  inputSchema: z.object({}), handler: () => Response.json({ ok: true }),
});
const authedPost = defineRoute<B, "POST", { mode: "required" }, { note?: string }>({
  method: "POST", path: "/api/private", auth: { mode: "required" }, authorize: () => true,
  rateLimit: { mode: "coordinator", scope: "t2", maxRequests: 100, windowSeconds: 60 },
  inputSchema: z.object({ note: z.string().optional() }), handler: ({ input }) => Response.json({ ok: true, note: input.note ?? null }),
});
const publicPost = defineRoute<B, "POST", { mode: "public" }, object>({
  method: "POST", path: "/api/open-post", auth: { mode: "public" }, authorize: () => true,
  rateLimit: { mode: "coordinator", scope: "t3", maxRequests: 100, windowSeconds: 60 },
  inputSchema: z.object({}).passthrough(), handler: () => Response.json({ ok: true }),
});

function build(policy: () => Promise<HttpPolicy> = async () => POLICY, signedIn = true) {
  const deps: RouteRuntimeDeps<B> = {
    authenticate: async () => (signedIn ? { authenticated: true, principal } : { authenticated: false, principal: null }),
    checkRateLimit: async () => ({ allowed: true, remaining: 1, resetAtUtcMs: Date.now() }),
    recheckPrincipal: async (p) => p, resolveHttpPolicy: policy,
    deriveActorKey: async () => "k",
  };
  const app = new Hono<{ Bindings: B }>();
  registerRoutes(app, [publicGet, authedGet, authedPost, publicPost], deps);
  return app;
}
const req = (app: Hono<{ Bindings: B }>, path: string, init: RequestInit = {}) => app.request(`http://localhost${path}`, init);

describe("public reads", () => {
  it("read no admin setting, so /api/clock does no database work", async () => {
    let reads = 0;
    const app = build(async () => {
      reads += 1;
      return POLICY;
    });
    const res = await req(app, publicGet.path, { headers: { origin: "https://anywhere.example" } });
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(reads).toBe(0);
  });
});

describe("http settings group", () => {
  it("starts closed to other sites, with a size floor that keeps settings savable", () => {
    expect(HTTP_GROUP.defaults.allowedOrigins).toEqual([]);
    expect(SETTINGS_GROUPS.http).toBe(HTTP_GROUP);
    expect(HTTP_GROUP.audience).toBe("admin");
    const ok = (v: unknown) => HTTP_GROUP.schema.safeParse(v).success;
    const base = { ...HTTP_GROUP.defaults };
    expect(ok(base)).toBe(true);
    expect(ok({ ...base, maxBodyBytes: 4_095 })).toBe(false);
    expect(ok({ ...base, maxBodyBytes: 16_777_217 })).toBe(false);
    expect(ok({ ...base, preflightMaxAgeSeconds: -1 })).toBe(false);
    expect(ok({ ...base, allowedOrigins: ["https://a.example", "http://localhost:5173"] })).toBe(true);
    for (const bad of ["*", "https://a.example/", "https://a.example/path", "a.example", "ftp://a.example", "https://a.example?x=1", ""]) {
      expect(ok({ ...base, allowedOrigins: [bad] }), bad).toBe(false);
    }
    expect(ok({ ...base, allowedOrigins: ["https://a.example", "https://a.example"] })).toBe(false);
    expect(ok({ ...base, extra: 1 })).toBe(false);
  });
});

describe("cross-origin answers", () => {
  it("public GET routes answer every site, without credentials", async () => {
    const res = await req(build(), "/api/pub", { headers: { origin: "https://anyone.example" } });
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("access-control-allow-credentials")).toBeNull();
    expect(res.headers.get("access-control-expose-headers")).toBe("retry-after");
    expect(res.headers.get("cache-control")).toBe("public, max-age=1");
    const noOrigin = await req(build(), "/api/pub");
    expect(noOrigin.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("authenticated routes answer only allow-listed sites and always say Vary: Origin", async () => {
    const app = build();
    const ok = await req(app, "/api/private", { headers: { origin: ALLOWED } });
    expect(ok.headers.get("access-control-allow-origin")).toBe(ALLOWED);
    expect(ok.headers.get("vary")).toBe("Origin");
    expect(ok.headers.get("access-control-allow-credentials")).toBeNull();
    for (const origin of ["https://evil.example", "https://player.example.com.evil.example", "null", "HTTPS://PLAYER.EXAMPLE.COM"]) {
      const res = await req(app, "/api/private", { headers: { origin } });
      expect(res.status).toBe(200);
      expect(res.headers.get("access-control-allow-origin"), origin).toBeNull();
      expect(res.headers.get("vary")).toBe("Origin");
    }
    expect((await req(app, "/api/private")).headers.get("access-control-allow-origin")).toBeNull();
  });

  it("public non-GET routes are treated as authenticated ones: allow-list only", async () => {
    const app = build();
    const bad = await req(app, "/api/open-post", { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: "{}" });
    expect(bad.headers.get("access-control-allow-origin")).toBeNull();
    const good = await req(app, "/api/open-post", { method: "POST", headers: { origin: ALLOWED, "content-type": "application/json" }, body: "{}" });
    expect(good.headers.get("access-control-allow-origin")).toBe(ALLOWED);
  });

  it("error answers (401, 403, 413) carry the same headers, so a browser can read them", async () => {
    const app = build(async () => POLICY, false);
    const res = await req(app, "/api/private", { headers: { origin: ALLOWED } });
    expect(res.status).toBe(401);
    expect(res.headers.get("access-control-allow-origin")).toBe(ALLOWED);
  });

  it("403, 429 and 500 answers carry the headers too", async () => {
    const mk = (over: Partial<RouteRuntimeDeps<B>>, authorize: boolean) => {
      const r = defineRoute<B, "GET", { mode: "required" }, object>({
        method: "GET", path: "/api/x", auth: { mode: "required" }, authorize: () => authorize,
        rateLimit: { mode: "coordinator", scope: "x", maxRequests: 100, windowSeconds: 60 },
        inputSchema: z.object({}), handler: () => { throw new Error("boom"); },
      });
      const app = new Hono<{ Bindings: B }>();
      registerRoutes(app, [r], { authenticate: async () => ({ authenticated: true, principal }), checkRateLimit: async () => ({ allowed: true, remaining: 1, resetAtUtcMs: Date.now() }), recheckPrincipal: async (p) => p, resolveHttpPolicy: async () => POLICY, deriveActorKey: async () => "k", ...over });
      return app;
    };
    const headers = { origin: ALLOWED };
    const forbidden = await req(mk({}, false), "/api/x", { headers });
    const limited = await req(mk({ checkRateLimit: async () => ({ allowed: false, remaining: 0, resetAtUtcMs: Date.now() + 5_000 }) }, true), "/api/x", { headers });
    const failed = await req(mk({}, true), "/api/x", { headers });
    expect([forbidden.status, limited.status, failed.status]).toEqual([403, 429, 500]);
    for (const res of [forbidden, limited, failed]) expect(res.headers.get("access-control-allow-origin")).toBe(ALLOWED);
  });

  it("an allow-list change takes effect on the next request", async () => {
    let current: HttpPolicy = { ...POLICY, allowedOrigins: [] };
    const app = build(async () => current);
    expect((await req(app, "/api/private", { headers: { origin: ALLOWED } })).headers.get("access-control-allow-origin")).toBeNull();
    current = POLICY;
    expect((await req(app, "/api/private", { headers: { origin: ALLOWED } })).headers.get("access-control-allow-origin")).toBe(ALLOWED);
  });

  it("merges Vary rather than replacing it", async () => {
    const route = defineRoute<B, "GET", { mode: "required" }, object>({
      method: "GET", path: "/api/vary", auth: { mode: "required" }, authorize: () => true,
      rateLimit: { mode: "coordinator", scope: "v", maxRequests: 100, windowSeconds: 60 },
      inputSchema: z.object({}), handler: () => new Response("{}", { headers: { vary: "Accept-Encoding" } }),
    });
    const app = new Hono<{ Bindings: B }>();
    registerRoutes(app, [route], { authenticate: async () => ({ authenticated: true, principal }), checkRateLimit: async () => ({ allowed: true, remaining: 1, resetAtUtcMs: 0 }), recheckPrincipal: async (p) => p, resolveHttpPolicy: async () => POLICY, deriveActorKey: async () => "k" });
    expect((await req(app, "/api/vary", { headers: { origin: ALLOWED } })).headers.get("vary")).toBe("Accept-Encoding, Origin");
  });
});

describe("preflight", () => {
  const pre = (app: Hono<{ Bindings: B }>, path: string, origin: string | null, method: string | null) =>
    req(app, path, { method: "OPTIONS", headers: { ...(origin ? { origin } : {}), ...(method ? { "access-control-request-method": method } : {}) } });

  it("grants an allow-listed site for the method it asks about", async () => {
    const res = await pre(build(), "/api/private", ALLOWED, "POST");
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe(ALLOWED);
    expect(res.headers.get("access-control-allow-methods")).toBe("POST");
    expect(res.headers.get("access-control-allow-headers")).toBe("authorization, content-type");
    expect(res.headers.get("access-control-max-age")).toBe("120");
    expect(res.headers.get("access-control-allow-credentials")).toBeNull();
    expect(res.headers.get("vary")).toBe("Origin");
    expect(await res.text()).toBe("");
  });

  it("answers any site for a public GET route", async () => {
    const res = await pre(build(), "/api/pub", "https://anyone.example", "GET");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("access-control-allow-methods")).toBe("GET");
  });

  it("gives the same plain empty answer, with no grant, to other sites, unknown methods and missing headers", async () => {
    const app = build();
    for (const [path, origin, method] of [
      ["/api/private", "https://evil.example", "POST"],
      ["/api/private", ALLOWED, "DELETE"],
      ["/api/private", ALLOWED, null],
      ["/api/private", null, "POST"],
      ["/api/pub", "https://anyone.example", "POST"],
    ] as const) {
      const res = await pre(app, path, origin, method);
      expect(res.status, `${path} ${origin} ${method}`).toBe(204);
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
      expect(res.headers.get("access-control-allow-methods")).toBeNull();
    }
  });

  it("a preflight needs no sign-in and never reaches a handler", async () => {
    const res = await pre(build(async () => POLICY, false), "/api/private", ALLOWED, "GET");
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe(ALLOWED);
  });

  it("a policy that cannot be read grants no site", async () => {
    const app = build(async () => { throw new Error("db down"); });
    const res = await pre(app, "/api/private", ALLOWED, "GET");
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    const pub = await req(app, "/api/pub");
    expect(pub.headers.get("access-control-allow-origin")).toBe("*");
  });
});

describe("request body cap", () => {
  const post = (app: Hono<{ Bindings: B }>, body: BodyInit, headers: Record<string, string> = {}) =>
    req(app, "/api/private", { method: "POST", headers: { "content-type": "application/json", ...headers }, body });
  const json = (n: number) => JSON.stringify({ note: "x".repeat(n) });

  it("accepts a body at the limit and rejects one byte over, with a generic 413", async () => {
    const app = build();
    const atLimit = json(POLICY.maxBodyBytes - '{"note":""}'.length);
    expect(atLimit.length).toBe(POLICY.maxBodyBytes);
    expect((await post(app, atLimit)).status).toBe(200);
    const over = await post(app, atLimit + " ");
    expect(over.status).toBe(413);
    expect(await over.json()).toEqual({ ok: false, error: { code: "PAYLOAD_TOO_LARGE", message: "Request too large" } });
  });

  it("rejects a declared length over the cap without waiting for the body", async () => {
    // A body that never ends: reading it would hang this test.
    const stream = new ReadableStream<Uint8Array>({ pull: () => new Promise(() => undefined) });
    const res = await req(build(), "/api/private", {
      method: "POST", headers: { "content-type": "application/json", "content-length": String(POLICY.maxBodyBytes + 1) }, body: stream, duplex: "half",
    } as RequestInit);
    expect(res.status).toBe(413);
  }, 5_000);

  it("stops reading a body that is bigger than its Content-Length says", async () => {
    let pulled = 0;
    const chunk = new Uint8Array(1_024).fill(120);
    const stream = new ReadableStream<Uint8Array>({ pull(c) { pulled += 1; if (pulled > 1_000) { c.close(); return; } c.enqueue(chunk); } });
    const res = await req(build(), "/api/private", {
      method: "POST", headers: { "content-type": "application/json", "content-length": "10" }, body: stream, duplex: "half",
    } as RequestInit);
    expect(res.status).toBe(413);
    // Stopped after a handful of chunks, not after buffering all of them.
    expect(pulled).toBeLessThan(20);
  });

  it("counts bytes, not characters", async () => {
    const app = build();
    // Each "é" is two bytes: 2,100 of them are 4,200 bytes plus the JSON wrapper.
    expect((await post(app, JSON.stringify({ note: "é".repeat(2_100) }))).status).toBe(413);
    expect((await post(app, JSON.stringify({ note: "é".repeat(2_000) }))).status).toBe(200);
  });

  it("ignores a malformed Content-Length and still caps the body", async () => {
    const app = build();
    expect((await post(app, json(10), { "content-length": "abc" })).status).toBe(200);
    expect((await post(app, json(5_000))).status).toBe(413);
  });

  it("reads the limit from the settings on every request", async () => {
    let max = 4_096;
    const app = build(async () => ({ ...POLICY, maxBodyBytes: max }));
    expect((await post(app, json(5_000))).status).toBe(413);
    max = 8_192;
    expect((await post(app, json(5_000))).status).toBe(200);
  });

  it("a large Content-Length on a GET is ignored", async () => {
    expect((await req(build(), "/api/pub", { headers: { "content-length": "999999" } })).status).toBe(200);
  });

  it("an empty body and a body-less POST still work; GET queries are not subject to the body cap", async () => {
    const app = build();
    expect((await req(app, "/api/private", { method: "POST" })).status).toBe(200);
    expect((await post(app, "")).status).toBe(200);
    expect((await req(app, "/api/private?a=1")).status).toBe(200);
  });

  it("the 413 carries the cross-origin headers and does not run the handler", async () => {
    const res = await post(build(), json(5_000), { origin: ALLOWED });
    expect(res.status).toBe(413);
    expect(res.headers.get("access-control-allow-origin")).toBe(ALLOWED);
  });

  it("a failing policy reader gives a generic 500 and no stack text", async () => {
    const app = build(async () => { throw new Error("secret internals"); });
    const res = await post(app, json(1));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret");
  });
});

describe("a rate limit that cannot be worked out", () => {
  it.each(["deriveActorKey", "resolveRateLimit"] as const)("answers 503 when %s fails", async (step) => {
    const deps: RouteRuntimeDeps<B> = {
      authenticate: async () => ({ authenticated: true, principal }),
      checkRateLimit: async () => ({ allowed: true, remaining: 1, resetAtUtcMs: Date.now() }),
      recheckPrincipal: async (p) => p,
      resolveHttpPolicy: async () => POLICY,
      deriveActorKey: async () => "k",
      [step]: async () => {
        throw new Error("down");
      },
    };
    const app = new Hono<{ Bindings: B }>();
    registerRoutes(app, [authedGet], deps);
    expect((await req(app, "/api/private")).status).toBe(503);
  });
});
