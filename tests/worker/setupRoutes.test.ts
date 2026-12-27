import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../../platform/contracts";
import { registerRoutes, type RouteRuntimeDeps } from "../../worker/http/defineRoute";
import { createApiRoutes, type UsageAdminServices } from "../../worker/routes";
import { TEST_HTTP_POLICY } from "./support/httpPolicy";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { createStudioSessionService } from "../../worker/services";
import { makeServices } from "./support/services";

const SESSION = "euno-session-secret-0123456789abcdef";
const SETUP = "my setup code";
const PASSWORD = "a long enough password";

function build() {
  const base = makeServices();
  const services = { ...base, studioSessions: createStudioSessionService(base.coordinator, base.usage, () => {}) };
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: SESSION, SETUP_CODE: SETUP }));
  const call = (method: string, path: string, cookie: string | undefined, body?: unknown) =>
    app.request(`https://euno.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...(cookie === undefined ? {} : { cookie }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { services, call };
}
const cookieOf = (res: Response): string => (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
type Items = { items: { id: string; done: boolean | null }[] };

describe("setup checklist route", () => {
  it("lists the steps in order and re-checks them from real data", async () => {
    const t = build();
    const admin = cookieOf(await t.call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
    const first = await (await t.call("GET", "/api/admin/setup", admin)).json<Items>();
    expect(first.items).toEqual([{ id: "admin", done: true }, { id: "branding", done: false }, { id: "storage", done: false }, { id: "limits", done: false }, { id: "tracks", done: false }, { id: "fallback", done: false }, { id: "broadcast", done: false }]);
    const preset = (await (await t.call("GET", "/api/admin/usage", admin)).json<{ presets: { id: string }[] }>()).presets[0];
    expect((await t.call("POST", "/api/admin/usage/preset", admin, { presetIds: [preset?.id] })).status).toBe(200);
    const after = await (await t.call("GET", "/api/admin/setup", admin)).json<Items>();
    expect(after.items.find((i) => i.id === "limits")?.done).toBe(true);
  });

  it("counts saved usage settings as a choice too", async () => {
    const t = build();
    const admin = cookieOf(await t.call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
    const settings = { limitsEnabled: false, protectionEnabled: false, cacheSeconds: 60, flushIntervalSeconds: 60 };
    expect((await t.call("PUT", "/api/admin/usage", admin, { settings })).status).toBe(200);
    const after = await (await t.call("GET", "/api/admin/setup", admin)).json<Items>();
    expect(after.items.find((i) => i.id === "limits")?.done).toBe(true);
  });

  it("counts the name as chosen once it is not the starting name", async () => {
    const t = build();
    const admin = cookieOf(await t.call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
    const done = async () => (await (await t.call("GET", "/api/admin/setup", admin)).json<Items>()).items.find((i) => i.id === "branding")?.done;
    expect(await done()).toBe(false);
    const station = { name: "Radio Test", tagline: "", timeZone: "UTC", requestTimeoutSeconds: 15 };
    expect((await t.call("PUT", "/api/admin/settings/station", admin, station)).status).toBe(200);
    expect(await done()).toBe(true);
  });

  it("does not count a changed tagline or time zone alone, nor the starting name saved again", async () => {
    const t = build();
    const admin = cookieOf(await t.call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
    const done = async () => (await (await t.call("GET", "/api/admin/setup", admin)).json<Items>()).items.find((i) => i.id === "branding")?.done;
    await t.call("PUT", "/api/admin/settings/station", admin, { name: "Your station", tagline: "Hi", timeZone: "Europe/Paris", requestTimeoutSeconds: 15 });
    expect(await done()).toBe(false);
  });

  it("ticks the test broadcast once a show has gone live, and names the DJ while it lasts", async () => {
    const t = build();
    const admin = cookieOf(await t.call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
    const done = async () => (await (await t.call("GET", "/api/admin/setup", admin)).json<Items>()).items.find((i) => i.id === "broadcast")?.done;
    const host = async () => (await (await t.call("GET", "/api/admin/on-air", admin)).json<{ hostName: string | null }>()).hostName;
    expect(await done()).toBe(false);
    expect(await host()).toBeNull();
    const { lease } = await (await t.call("POST", "/api/studio/lease/acquire", admin, { channelId: "default" })).json<{ lease: { epoch: number } }>();
    const command = { type: "broadcast.start", payload: { mode: "voice_over_autodj", title: "Night" } };
    expect((await t.call("POST", "/api/studio/command", admin, { channelId: "default", epoch: lease.epoch, command })).status).toBe(200);
    expect(await done()).toBe(true);
    expect(await host()).toBe("admin");
  });

  it("is for site-wide admins only and never cached", async () => {
    const t = build();
    const admin = cookieOf(await t.call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
    await t.call("POST", "/api/admin/users", admin, { username: "anna", password: PASSWORD, role: "dj" });
    const dj = cookieOf(await t.call("POST", "/api/auth/sign-in", undefined, { username: "anna", password: PASSWORD }));
    expect((await t.call("GET", "/api/admin/setup", undefined)).status).toBe(401);
    expect((await t.call("GET", "/api/admin/setup", dj)).status).toBe(403);
    expect((await t.call("GET", "/api/admin/on-air", dj)).status).toBe(403);
    expect((await t.call("GET", "/api/admin/setup", admin)).headers.get("cache-control")).toBe("no-store");
  });
});

const NOW = Date.UTC(2026, 5, 10, 12);
const adminPrincipal = makePrincipal({ userId: "u1", role: "admin", channels: { kind: "all" }, issuedAtUtcMs: NOW, expiresAtUtcMs: NOW + 3_600_000 });

function bare(usage: UsageAdminServices | null, allowed = true) {
  const deps: RouteRuntimeDeps<Record<string, never>> = {
    authenticate: () => Promise.resolve({ authenticated: true, principal: adminPrincipal }),
    checkRateLimit: () => Promise.resolve({ allowed, remaining: 0, resetAtUtcMs: NOW + 1000 }),
    recheckPrincipal: async (p) => p,
    resolveHttpPolicy: TEST_HTTP_POLICY,
    deriveActorKey: () => Promise.resolve("actor"),
  };
  const app = new Hono<{ Bindings: Record<string, never> }>();
  registerRoutes(app, createApiRoutes<Record<string, never>>(usage === null ? undefined : { resolveUsageAdmin: () => usage }), deps);
  return app.request("http://localhost/api/admin/setup");
}
const store = (load: () => Promise<unknown>) => ({ settingsStore: { loadSettings: load, listLimits: async () => [] } }) as unknown as UsageAdminServices;

describe("setup checklist route, edge cases", () => {
  it("counts limits as not chosen when there is no usage service", async () => {
    const res = await bare(null);
    expect(res.status).toBe(200);
    expect((await res.json<Items>()).items).toEqual([{ id: "admin", done: true }, { id: "branding", done: false }, { id: "storage", done: false }, { id: "limits", done: false }, { id: "tracks", done: false }, { id: "fallback", done: false }, { id: "broadcast", done: false }]);
  });

  it("leaves only the failed step unknown, without saying why", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await bare(store(() => Promise.reject(new Error("database down"))));
    quiet.mockRestore();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const text = await res.text();
    expect(text).not.toContain("database down");
    const items = (JSON.parse(text) as Items).items;
    expect(items.find((i) => i.id === "limits")?.done).toBeNull();
    expect(items.find((i) => i.id === "admin")?.done).toBe(true);
  });

  it("is rate limited", async () => {
    expect((await bare(null, false)).status).toBe(429);
  });
});

describe("tracks and fallback items", () => {
  it("need a track in the Library, and a fallback playlist that holds one", async () => {
    const t = build();
    const admin = cookieOf(await t.call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
    const state = async () => Object.fromEntries((await (await t.call("GET", "/api/admin/setup", admin)).json<Items>()).items.map((i) => [i.id, i.done]));
    const db = t.services.usage.database;
    await db.execute("INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES ('o', 'main', 'audio/o', 'h', 10, 'audio/mpeg', 1, 1)");
    await db.execute("INSERT INTO playlists (id, name, mode, created_at_utc_ms) VALUES ('p', 'Fallback', 'fallback', 1)");
    expect(await state()).toMatchObject({ tracks: false, fallback: false });
    await db.execute("INSERT INTO tracks (id, stored_object_id, title, artist, album, artist_key, album_key, duration_ms, is_jingle, allow_loop_mix, created_at_utc_ms) VALUES ('t', 'o', 'Song', '', '', '', '', 1000, 0, 0, 1)");
    expect(await state()).toMatchObject({ tracks: true, fallback: false });
    await db.execute("INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES ('p', 't', 1)");
    expect(await state()).toMatchObject({ tracks: true, fallback: true });
  });
});
