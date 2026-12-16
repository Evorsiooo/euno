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

  it("refuses an odd channel name with the generic error", async () => {
    const res = await build().get("/api/now-playing?channelId=a%20b");
    expect(res.status).toBe(400);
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
