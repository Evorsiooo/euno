import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { SqlVoiceSessionStore } from "../../platform/adapters/voice";
import { makePrincipal, type RateLimitRequest, type SessionPrincipal } from "../../platform/contracts";
import { createRuntimeDeps } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { registerRoutes } from "../../worker/http/defineRoute";
import { createApiRoutes } from "../../worker/routes";
import type { StudioSyncOutcome } from "../../worker/routes/studio";
import { VoiceShowService } from "../../worker/voiceShows";
import { makeServices } from "./support/services";
import { NOW, rig } from "./support/voiceRig";

const principal = (role: SessionPrincipal["role"], channels: readonly string[] | "all" = "all"): SessionPrincipal =>
  makePrincipal({ userId: `u-${role}`, role, channels: channels === "all" ? { kind: "all" } : { kind: "channels", channelIds: channels }, issuedAtUtcMs: NOW, expiresAtUtcMs: NOW + 3_600_000 });

function routes(who: SessionPrincipal | null, withVoice = true) {
  const { service } = rig();
  const services = makeServices();
  const seen: RateLimitRequest[] = [];
  const app = new Hono<{ Bindings: Record<string, never> }>();
  const deps = {
    ...createRuntimeDeps(services, parseAppConfig({})),
    authenticate: () => Promise.resolve({ authenticated: who !== null, principal: who }),
    recheckPrincipal: (p: SessionPrincipal) => Promise.resolve(p),
    checkRateLimit: (req: RateLimitRequest) => { seen.push(req); return Promise.resolve({ allowed: true, remaining: 1, resetAtUtcMs: NOW }); },
    deriveActorKey: () => Promise.resolve("actor"),
  };
  registerRoutes(app, createApiRoutes<Record<string, never>>({ resolveVoice: () => (withVoice ? service : null) }), deps);
  const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { post, seen };
}

describe("voice routes", () => {
  it("lets a DJ with access to the channel join and end, and rate limits each route by its own scope", async () => {
    const { post, seen } = routes(principal("dj", ["main"]));
    const join = await post("/api/studio/voice/join", { channelId: "main" });
    expect(join.status).toBe(200);
    const body = await join.json<{ join: { token: string } }>();
    expect(body).toMatchObject({ ok: true, plan: "start", backup: null, join: { providerId: "a" } });
    expect(body.join.token).not.toBe("");
    expect((await post("/api/studio/voice/join", { channelId: "main", role: "cohost" })).status).toBe(200);
    expect((await post("/api/studio/voice/end", { channelId: "main" })).status).toBe(200);
    expect(seen.map((r) => r.key)).toEqual([
      "route:studio.voice.join:actor:actor", "route:studio.voice.join:actor:actor", "route:studio.voice.end:actor:actor",
    ]);
  });

  it("answers 401 to anonymous callers and 403 to listeners and to DJs of another channel", async () => {
    for (const path of ["/api/studio/voice/join", "/api/studio/voice/end"]) {
      expect((await routes(null).post(path, { channelId: "main" })).status).toBe(401);
      expect((await routes(principal("listener")).post(path, { channelId: "main" })).status).toBe(403);
      expect((await routes(principal("dj", ["other"])).post(path, { channelId: "main" })).status).toBe(403);
    }
  });

  it("tells the DJ where the show is without issuing a join", async () => {
    const { post } = routes(principal("admin"));
    const before = await (await post("/api/studio/voice/state", { channelId: "main" })).json();
    expect(before).toEqual({ ok: true, activeProviderId: null, plan: "start", listenersPaused: false });
    await post("/api/studio/voice/join", { channelId: "main" });
    const during = await (await post("/api/studio/voice/state", { channelId: "main" })).json();
    expect(during).toEqual({ ok: true, activeProviderId: "a", plan: "stay", listenersPaused: false });
    expect((await routes(principal("listener")).post("/api/studio/voice/state", { channelId: "main" })).status).toBe(403);
  });

  it("rejects bad input with the generic 400", async () => {
    const { post } = routes(principal("admin"));
    for (const body of [{}, { channelId: "bad id!" }, { channelId: "main", role: "guest" }, { channelId: "main", role: "listener" }]) {
      const res = await post("/api/studio/voice/join", body);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", message: "Invalid request parameters" } });
    }
  });

  it("lets anyone listen: off before a show, a join during one, with no sign-in", async () => {
    const dj = routes(principal("dj", ["main"]));
    const anon = routes(null);
    expect(await (await anon.post("/api/voice/listen", { channelId: "main" })).json()).toEqual({ ok: true, status: "off" });
    // Each rig has its own show; start one in the same rig by using an admin-capable principal for both calls.
    const both = routes(principal("admin"));
    await both.post("/api/studio/voice/join", { channelId: "main" });
    const out = await (await both.post("/api/voice/listen", { channelId: "main" })).json();
    expect(out).toMatchObject({ ok: true, status: "joined", join: { providerId: "a" } });
    expect(dj.seen).toEqual([]);
    expect(anon.seen.map((r) => r.key)).toEqual(["route:voice.listen:actor:actor"]);
  });

  it("with the bot check on, asks for it only when a join would be handed out", async () => {
    const { service } = rig();
    const app = new Hono<{ Bindings: Record<string, never> }>();
    registerRoutes(app, createApiRoutes<Record<string, never>>({ resolveVoice: () => service }), {
      ...createRuntimeDeps(makeServices(), parseAppConfig({})),
      authenticate: () => Promise.resolve({ authenticated: true, principal: principal("admin") }),
      recheckPrincipal: (p: SessionPrincipal) => Promise.resolve(p),
      checkRateLimit: () => Promise.resolve({ allowed: true, remaining: 1, resetAtUtcMs: NOW }),
      deriveActorKey: () => Promise.resolve("actor"),
      botCheck: () => Promise.resolve({ siteKey: "k", guard: { verifyToken: () => Promise.resolve({ verified: true, reason: null }) } }),
    });
    const listen = (extra: Record<string, string> = {}) =>
      app.request("/api/voice/listen", { method: "POST", headers: { "content-type": "application/json", ...extra }, body: JSON.stringify({ channelId: "main" }) });

    expect(await (await listen()).json()).toEqual({ ok: true, status: "off" });
    await app.request("/api/studio/voice/join", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ channelId: "main" }) });
    const asked = await listen();
    expect(asked.status).toBe(403);
    expect(await asked.json()).toMatchObject({ error: { code: "BOT_CHECK" }, siteKey: "k" });
    expect(await (await listen({ "x-bot-check": "answer" })).json()).toMatchObject({ status: "joined" });
  });

  it("tells a listener without voice that a show is running, so their player watches the queue", async () => {
    const app = new Hono<{ Bindings: Record<string, never> }>();
    const deps = {
      ...createRuntimeDeps(makeServices(), parseAppConfig({})),
      checkRateLimit: () => Promise.resolve({ allowed: true, remaining: 1, resetAtUtcMs: NOW }),
      deriveActorKey: () => Promise.resolve("actor"),
    };
    const sync = () => Promise.resolve({ status: "ok", live: true } as unknown as StudioSyncOutcome);
    registerRoutes(app, createApiRoutes<Record<string, never>>({ resolveStudioSessions: () => ({ sync, submit: () => Promise.reject(new Error("unused")) }) }), deps);
    const res = await app.request("/api/voice/listen", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ channelId: "main" }) });
    expect(await res.json()).toEqual({ ok: true, status: "off", show: true });
  });

  it("takes a listener's still-here signal with no sign-in: off without a show, counted during one, limited by its own scope", async () => {
    const anon = routes(null);
    expect(await (await anon.post("/api/voice/heartbeat", { channelId: "main" })).json()).toEqual({ ok: true, status: "off" });
    expect(anon.seen.map((r) => r.key)).toEqual(["route:voice.heartbeat:actor:actor"]);
    const both = routes(principal("admin"));
    await both.post("/api/studio/voice/join", { channelId: "main" });
    expect(await (await both.post("/api/voice/heartbeat", { channelId: "main" })).json()).toMatchObject({ ok: true, status: "counted" });
    expect((await anon.post("/api/voice/heartbeat", {})).status).toBe(400);
  });

  it("answers the same generic 503 when voice is not set up or fails, and never shows detail", async () => {
    const none = routes(principal("admin"), false);
    for (const path of ["/api/studio/voice/join", "/api/studio/voice/end"]) {
      const res = await none.post(path, { channelId: "main" });
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ ok: false, error: { code: "SERVICE_UNAVAILABLE", message: "Voice unavailable" } });
    }
    // The studio asks before Go live, so it can say there is no live voice.
    expect(await (await none.post("/api/studio/voice/state", { channelId: "main" })).json()).toEqual({ ok: true, available: false });
    expect(await (await none.post("/api/voice/listen", { channelId: "main" })).json()).toEqual({ ok: true, status: "off" });

    const failing = new VoiceShowService({ router: rig().router, store: { load: () => Promise.reject(new Error("db-secret")) } as unknown as SqlVoiceSessionStore, log: () => undefined });
    const app = new Hono<{ Bindings: Record<string, never> }>();
    const services = makeServices();
    registerRoutes(app, createApiRoutes<Record<string, never>>({ resolveVoice: () => failing }), {
      ...createRuntimeDeps(services, parseAppConfig({})),
      authenticate: () => Promise.resolve({ authenticated: true, principal: principal("admin") }),
      recheckPrincipal: (p: SessionPrincipal) => Promise.resolve(p),
      checkRateLimit: () => Promise.resolve({ allowed: true, remaining: 1, resetAtUtcMs: NOW }),
      deriveActorKey: () => Promise.resolve("actor"),
    });
    for (const [path, body] of [["/api/studio/voice/join", { channelId: "m" }], ["/api/voice/listen", { channelId: "m" }], ["/api/voice/heartbeat", { channelId: "m" }], ["/api/studio/voice/end", { channelId: "m" }]] as const) {
      const res = await app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      expect(res.status).toBe(503);
      expect(JSON.stringify(await res.json())).not.toContain("secret");
    }
  });
});
