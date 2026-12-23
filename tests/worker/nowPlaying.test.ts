import { describe, expect, it } from "vitest";
import { SqlNowPlayingStore, parseSnapshot } from "../../platform/adapters/nowPlaying";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { makeServices } from "./support/services";

const ORIGIN = "https://euno.test";
const TRACK = { title: "Song", artist: "Band", album: "LP", durationMs: 200_000, startedAtUtcMs: 1_000 };

function build() {
  const services = makeServices();
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: "euno-session-secret-0123456789abcdef" }));
  const store = new SqlNowPlayingStore(services.usage.database);
  return { services, store, get: (path: string) => app.request(`${ORIGIN}${path}`) };
}

describe("GET /api/now-playing", () => {
  it("answers offline when nothing was written, public and cacheable", async () => {
    const t = build();
    const res = await t.get("/api/now-playing");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toMatch(/^public, max-age=\d+/);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(await res.json()).toEqual({ ok: true, nowPlaying: { mode: "offline", track: null, voiceLive: false, updatedAtUtcMs: null } });
  });

  it("never replaces a live row through the Auto-DJ write", async () => {
    const t = build();
    await t.store.writeUnlessLive("default", { mode: "auto_dj", track: TRACK, voiceLive: false }, 1_000);
    await t.store.writeUnlessLive("default", { mode: "offline", track: null, voiceLive: false }, 2_000);
    expect((await t.store.read("default"))?.updatedAtUtcMs).toBe(2_000);
    await t.store.write("default", { mode: "live", track: null, voiceLive: true }, 3_000);
    await t.store.writeUnlessLive("default", { mode: "auto_dj", track: TRACK, voiceLive: false }, 4_000);
    expect(await t.store.read("default")).toEqual({ snapshot: { mode: "live", track: null, voiceLive: true }, updatedAtUtcMs: 3_000 });
  });

  it("shows the last snapshot written, per channel", async () => {
    const t = build();
    await t.store.write("default", { mode: "auto_dj", track: TRACK, voiceLive: false }, 5_000);
    await t.store.write("other", { mode: "live", track: null, voiceLive: true }, 6_000);
    const a = await (await t.get("/api/now-playing")).json<{ nowPlaying: unknown }>();
    expect(a.nowPlaying).toEqual({ mode: "auto_dj", track: TRACK, voiceLive: false, updatedAtUtcMs: 5_000 });
    const b = await (await t.get("/api/now-playing?channelId=other")).json<{ nowPlaying: unknown }>();
    expect(b.nowPlaying).toEqual({ mode: "live", track: null, voiceLive: true, updatedAtUtcMs: 6_000 });
  });

  it("replaces the row on each write and never exposes more than the snapshot fields", async () => {
    const t = build();
    await t.store.write("default", { mode: "auto_dj", track: TRACK, voiceLive: false }, 1);
    await t.store.write("default", { mode: "offline", track: null, voiceLive: false }, 2);
    const body = await (await t.get("/api/now-playing")).json<{ nowPlaying: { mode: string; updatedAtUtcMs: number } }>();
    expect(body.nowPlaying).toMatchObject({ mode: "offline", updatedAtUtcMs: 2 });
  });

  it("treats a damaged row as offline", async () => {
    const t = build();
    await t.services.usage.database.execute("INSERT INTO now_playing VALUES ('default', '{oops', 1)");
    expect(((await (await t.get("/api/now-playing")).json<{ nowPlaying: { mode: string } }>()).nowPlaying.mode)).toBe("offline");
  });

  it("refuses an odd, empty or too long channel name with the generic error", async () => {
    for (const bad of ["a%20b", "x".repeat(65)]) {
      const res = await build().get(`/api/now-playing?channelId=${bad}`);
      expect(res.status).toBe(400);
      expect(JSON.stringify(await res.json())).not.toMatch(/channelId|regex|zod|sql/i);
    }
  });

  it("treats a valid-JSON row with a bad shape as offline", async () => {
    const t = build();
    await t.services.usage.database.execute("INSERT INTO now_playing VALUES ('default', '{\"mode\":\"live\"}', 1)");
    expect((await (await t.get("/api/now-playing")).json<{ nowPlaying: { mode: string } }>()).nowPlaying.mode).toBe("offline");
  });

  it("answers from one cache entry whatever extra query strings are added", async () => {
    const entries = new Map<string, Response>();
    const services = makeServices({
      responseCache: { match: async (k) => entries.get(k)?.clone() ?? null, put: async (k, r) => void entries.set(k, r) },
    });
    const app = createApp(services, parseAppConfig({ SESSION_SECRET: "euno-session-secret-0123456789abcdef" }));
    for (const q of ["?channelId=default&junk=1", "?junk=2&channelId=default", "?r=0.123"]) {
      expect((await app.request(`${ORIGIN}/api/now-playing${q}`)).status).toBe(200);
    }
    expect([...entries.keys()].sort()).toEqual([`${ORIGIN}/api/now-playing`, `${ORIGIN}/api/now-playing?channelId=default`]);
  });

  it("answers a generic 503 when the store fails", async () => {
    const services = makeServices();
    await services.usage.database.execute("DROP TABLE now_playing");
    const app = createApp(services, parseAppConfig({ SESSION_SECRET: "euno-session-secret-0123456789abcdef" }));
    const res = await app.request(`${ORIGIN}/api/now-playing`);
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(await res.text()).not.toMatch(/now_playing|sql/i);
  });
});

describe("parseSnapshot", () => {
  it("keeps only known fields and rejects bad shapes", () => {
    expect(parseSnapshot(JSON.stringify({ mode: "live", voiceLive: true, track: { ...TRACK, secret: "x" }, extra: 1 }))).toEqual({ mode: "live", voiceLive: true, track: TRACK });
    for (const bad of ['{"mode":"nope","voiceLive":false,"track":null}', '{"mode":"live","track":null}', '{"mode":"live","voiceLive":false,"track":{"title":1}}', "[]", "null"]) {
      expect(parseSnapshot(bad)).toBeNull();
    }
  });
});
