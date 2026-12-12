import { describe, expect, it } from "vitest";
import { RATE_LIMITS_GROUP, VOICE_GROUP } from "../../platform/settings";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { createApiRoutes } from "../../worker/routes";
import { makeServices } from "./support/services";

const SECRET = "euno-session-secret-0123456789abcdef";
const ORIGIN = "https://euno.test";

/** An app whose visitor address is the `x-test-address` header, so one test can play several visitors. */
function build(config: Record<string, string> = { SESSION_SECRET: SECRET }, services = makeServices({ clientAddress: (r) => r.headers.get("x-test-address") })) {
  const app = createApp(services, parseAppConfig(config));
  const listen = (address: string | null) =>
    app.request(`${ORIGIN}/api/voice/listen`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(address === null ? {} : { "x-test-address": address }) },
      body: JSON.stringify({ channelId: "default" }),
    });
  return { app, services, listen };
}

const limitedStatus = async (res: Response): Promise<boolean> => res.status === 429;

describe("anonymous rate limit", () => {
  it("ships seeds that keep one visitor's counted voice time far below the old 300 minutes per minute", () => {
    const { listenerJoinMinutes, listenerHeartbeatMinutes } = VOICE_GROUP.defaults;
    const joins = RATE_LIMITS_GROUP.defaults["voice.listen"];
    const beats = RATE_LIMITS_GROUP.defaults["voice.heartbeat"];
    const perMinute = (joins.maxRequests / joins.windowSeconds) * 60 * listenerJoinMinutes + (beats.maxRequests / beats.windowSeconds) * 60 * listenerHeartbeatMinutes;
    expect(perMinute).toBeLessThanOrEqual(5);
    // Heartbeats alone can never count more time than has passed.
    expect((beats.maxRequests * listenerHeartbeatMinutes * 60) / beats.windowSeconds).toBeLessThanOrEqual(1);
  });

  it("counts each visitor on their own, and the admin's saved limit replaces the seed", async () => {
    const t = build();
    await t.services.settings.save("rateLimits", {
      ...RATE_LIMITS_GROUP.defaults,
      "voice.listen": { maxRequests: 5, windowSeconds: 60 },
    });
    const first = [];
    for (let i = 0; i < 6; i += 1) first.push(await limitedStatus(await t.listen("198.51.100.1")));
    expect(first).toEqual([false, false, false, false, false, true]);
    expect(await limitedStatus(await t.listen("198.51.100.2"))).toBe(false);
    const refused = await t.listen("198.51.100.1");
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    expect(await refused.json()).toEqual({ ok: false, error: { code: "RATE_LIMITED", message: "Too many requests" } });
  });

  it("holds across app instances that share a database and a secret, with no salt configured", async () => {
    const services = makeServices({ clientAddress: (r) => r.headers.get("x-test-address") });
    await services.settings.save("rateLimits", { ...RATE_LIMITS_GROUP.defaults, "voice.listen": { maxRequests: 6, windowSeconds: 60 } });
    const a = build({ SESSION_SECRET: SECRET }, services);
    const b = build({ SESSION_SECRET: SECRET }, services);
    for (let i = 0; i < 3; i += 1) {
      expect((await a.listen("198.51.100.7")).status).not.toBe(429);
      expect((await b.listen("198.51.100.7")).status).not.toBe(429);
    }
    expect((await a.listen("198.51.100.7")).status).toBe(429);
    expect((await b.listen("198.51.100.7")).status).toBe(429);
  });

  it("puts visitors with no known address in one shared bucket", async () => {
    const t = build();
    await t.services.settings.save("rateLimits", { ...RATE_LIMITS_GROUP.defaults, "voice.listen": { maxRequests: 5, windowSeconds: 60 } });
    for (let i = 0; i < 5; i += 1) expect((await t.listen(null)).status).not.toBe(429);
    expect((await t.listen(null)).status).toBe(429);
  });
});

describe("visitor key salt", () => {
  const same = async (a: Record<string, string>, b: Record<string, string>): Promise<boolean> => {
    // Two apps give the same key only when their salts match; observed through a shared limit.
    const services = makeServices({ clientAddress: () => "203.0.113.5" });
    await services.settings.save("rateLimits", { ...RATE_LIMITS_GROUP.defaults, "voice.listen": { maxRequests: 5, windowSeconds: 60 } });
    const one = build(a, services);
    const two = build(b, services);
    for (let i = 0; i < 5; i += 1) await one.listen("198.51.100.9");
    return (await two.listen("198.51.100.9")).status === 429;
  };

  it("an explicit salt wins over the session secret", async () => {
    expect(await same({ SESSION_SECRET: SECRET, IP_HASH_SALT: "s1" }, { SESSION_SECRET: "another-session-secret-0123456789abcdef", IP_HASH_SALT: "s1" })).toBe(true);
    expect(await same({ SESSION_SECRET: SECRET, IP_HASH_SALT: "s1" }, { SESSION_SECRET: SECRET })).toBe(false);
  });

  it("the same session secret gives the same key, a different one does not", async () => {
    expect(await same({ SESSION_SECRET: SECRET }, { SESSION_SECRET: SECRET })).toBe(true);
    expect(await same({ SESSION_SECRET: SECRET }, { SESSION_SECRET: "another-session-secret-0123456789abcdef" })).toBe(false);
  });

  it("with neither, each app instance counts on its own", async () => {
    expect(await same({}, {})).toBe(false);
  });
});

describe("route limit seeds", () => {
  const routes = createApiRoutes<unknown>();

  it("every limited route names a scope that is an admin setting, with the setting's default as its seed", () => {
    const limited = routes.filter((r) => r.rateLimit.mode === "coordinator");
    expect(limited.length).toBeGreaterThan(10);
    for (const route of limited) {
      if (route.rateLimit.mode !== "coordinator") continue;
      const entry = (RATE_LIMITS_GROUP.defaults as Record<string, { maxRequests: number; windowSeconds: number }>)[route.rateLimit.scope];
      expect(entry, `${route.method} ${route.path}`).toBeDefined();
      expect({ maxRequests: route.rateLimit.maxRequests, windowSeconds: route.rateLimit.windowSeconds }).toEqual(entry);
    }
  });

  it("every admin setting entry is used by a route", () => {
    const scopes = routes.flatMap((r) => (r.rateLimit.mode === "coordinator" ? [r.rateLimit.scope] : []));
    expect([...new Set(scopes)].sort()).toEqual(Object.keys(RATE_LIMITS_GROUP.defaults).sort());
  });

  it("public routes have either a limit or cache headers, never neither", () => {
    for (const route of routes) {
      expect(["coordinator", "cacheable-read"], `${route.method} ${route.path}`).toContain(route.rateLimit.mode);
      if (route.rateLimit.mode === "cacheable-read") {
        expect(route.method).toBe("GET");
        expect(route.auth.mode).toBe("public");
      }
    }
  });
});
