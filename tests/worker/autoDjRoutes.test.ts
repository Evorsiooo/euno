import { afterEach, describe, expect, it, vi } from "vitest";
import { SqlAutoDjStore } from "../../platform/adapters/autoDj";
import { SqlLibraryStore } from "../../platform/adapters/library";
import { SqlNowPlayingStore } from "../../platform/adapters/nowPlaying";
import { SqlPlaylistStore } from "../../platform/adapters/playlists";
import type { ObjectStorage } from "../../platform/contracts";
import { createApp } from "../../worker/app";
import { createAutoDjRuntime } from "../../worker/autoDj";
import { createPlayHistory } from "../../worker/history";
import type { AutoDjRuntime } from "../../worker/routes/timeline";
import { parseAppConfig } from "../../worker/config";
import { makeServices } from "./support/services";

const NOW = Date.parse("2026-03-02T10:00:00Z");
const storage = { getPublicUrl: (_target: string, key: string) => `https://cdn.test/${key}` } as unknown as ObjectStorage;
const NO_CUES = { startMs: null, introMs: null, outroMs: null, endMs: null };

function build() {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  const services = makeServices({ storage });
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: "euno-session-secret-0123456789abcdef", SETUP_CODE: "code" }));
  const db = services.usage.database;
  const library = new SqlLibraryStore(db);
  const addTrack = async (n: number, isJingle = false) => {
    const id = `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
    await db.execute(
      "INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES (?, 'main', ?, ?, 10, 'audio/mpeg', 1, 1)",
      [`obj-${n}`, `audio/${n}.mp3`, `hash-${n}`],
    );
    await library.add({
      id, storedObjectId: `obj-${n}`, title: `Song ${n}`, artist: `Artist ${n}`, album: `Album ${n}`, durationMs: 180_000,
      bpm: null, energy: null, camelotKey: null, beatOffsetMs: null, integratedLufs: null, cues: NO_CUES, isJingle, allowLoopMix: false, createdAtUtcMs: n,
    });
    return id;
  };
  const get = (path: string) => app.request(`https://euno.test${path}`);
  return { services, db, addTrack, get, playlists: new SqlPlaylistStore(db), nowPlaying: new SqlNowPlayingStore(db) };
}

interface Timeline {
  serverTimeUtcMs: number;
  items: { itemId: string; trackId: string; mediaUrl: string; startUtcMs: number; durationMs: number }[];
  tracks: Record<string, { title: string; artist: string; album: string }>;
}
const rows = async (t: ReturnType<typeof build>) => (await t.db.query<{ revision: number }>("SELECT revision FROM auto_dj_state")).rows;

afterEach(() => vi.useRealTimers());

describe("GET /api/timeline", () => {
  it("builds a timeline from the library when no playlist has tracks, and writes the now-playing row", async () => {
    const t = build();
    await t.addTrack(1);
    await t.addTrack(2);
    const res = await t.get("/api/timeline");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toMatch(/^public, max-age=\d+/);
    const body = await res.json<Timeline>();
    expect(body.serverTimeUtcMs).toBe(NOW);
    expect(body.items[0]).toMatchObject({ startUtcMs: NOW });
    expect(body.items[0]?.mediaUrl).toMatch(/^https:\/\/cdn\.test\/audio\/\d\.mp3$/);
    expect(body.tracks[body.items[0]!.trackId]?.title).toMatch(/^Song \d$/);
    const stored = await t.nowPlaying.read("default");
    expect(stored?.snapshot).toMatchObject({ mode: "auto_dj", track: { startedAtUtcMs: NOW } });
  });

  it("writes once however many ask, until the timeline runs low", async () => {
    const t = build();
    await t.addTrack(1);
    const first = await (await t.get("/api/timeline")).json<Timeline>();
    await Promise.all([t.get("/api/timeline"), t.get("/api/now-playing"), t.get("/api/timeline")]);
    expect(await rows(t)).toEqual([{ revision: 1 }]);
    vi.setSystemTime(NOW + 14 * 60_000);
    const later = await (await t.get("/api/timeline")).json<Timeline>();
    expect(await rows(t)).toEqual([{ revision: 2 }]);
    const onAir = later.items.find((item) => item.startUtcMs + item.durationMs > NOW + 14 * 60_000);
    expect(first.items.map((item) => item.itemId)).toContain(onAir?.itemId);
  });

  it("gives every listener the same timeline when two requests advance at once", async () => {
    const t = build();
    await t.addTrack(1);
    await t.addTrack(2);
    await t.addTrack(3);
    const [a, b] = await Promise.all([t.get("/api/timeline"), t.get("/api/timeline?x=1")]);
    expect((await a.json<Timeline>()).items).toEqual((await b.json<Timeline>()).items);
  });

  it("answers an empty timeline for an empty library, and never creates a row for an unknown channel", async () => {
    const t = build();
    expect((await (await t.get("/api/timeline")).json<Timeline>()).items).toEqual([]);
    await t.addTrack(1);
    expect((await (await t.get("/api/timeline?channelId=nope")).json<Timeline>()).items).toEqual([]);
    expect(await rows(t)).toEqual([]);
    expect(await t.nowPlaying.read("nope")).toBeNull();
  });

  it("does not name a track hidden by Jingle Mode", async () => {
    const t = build();
    const id = await t.addTrack(1);
    const playlistId = "00000000-0000-0000-0000-0000000000a1";
    await t.playlists.create(playlistId, { name: "IDs", mode: "general", interval: null, weight: 1, jingleMode: true, enabled: true }, NOW);
    await t.playlists.addTracks(playlistId, [id]);
    const body = await (await t.get("/api/timeline")).json<Timeline>();
    expect(body.items.length).toBeGreaterThan(0);
    expect(body.tracks).toEqual({});
    expect((await t.nowPlaying.read("default"))?.snapshot.track).toBeNull();
  });

  it("plays a playlist limited to certain days only on those days", async () => {
    const t = build();
    const usual = await t.addTrack(1);
    const special = await t.addTrack(2);
    const list = { mode: "general" as const, interval: null, weight: 1, jingleMode: false, enabled: true };
    await t.playlists.create("00000000-0000-0000-0000-0000000000b1", { name: "Usual", ...list }, NOW);
    await t.playlists.addTracks("00000000-0000-0000-0000-0000000000b1", [usual]);
    // NOW is a Monday; this one plays on Saturdays.
    await t.playlists.create("00000000-0000-0000-0000-0000000000b2", { name: "Weekend", ...list, hours: { days: [6], windows: [], fromDate: null, toDate: null } }, NOW);
    await t.playlists.addTracks("00000000-0000-0000-0000-0000000000b2", [special]);
    const body = await (await t.get("/api/timeline")).json<Timeline>();
    expect(new Set(body.items.map((item) => item.trackId))).toEqual(new Set([usual]));
  });

  it("leaves a live show's now-playing row alone", async () => {
    const t = build();
    await t.addTrack(1);
    await t.nowPlaying.write("default", { mode: "live", track: null, voiceLive: true }, 1);
    await t.get("/api/timeline");
    expect((await t.nowPlaying.read("default"))?.snapshot.mode).toBe("live");
  });

  it("never writes over a live show's row, even one written just before", async () => {
    const t = build();
    const idle = { mode: "auto_dj", track: null, voiceLive: false } as const;
    await t.nowPlaying.writeUnlessLive("default", idle, 1);
    expect((await t.nowPlaying.read("default"))?.snapshot.mode).toBe("auto_dj");
    await t.nowPlaying.write("default", { mode: "live", track: null, voiceLive: true }, 2);
    await t.nowPlaying.writeUnlessLive("default", idle, 3);
    expect((await t.nowPlaying.read("default"))?.snapshot.mode).toBe("live");
  });

  it("plays the library between station IDs when the only playlist is an every-X one", async () => {
    const t = build();
    const id = await t.addTrack(1);
    await t.addTrack(2);
    await t.addTrack(3);
    const playlistId = "00000000-0000-0000-0000-0000000000a2";
    await t.playlists.create(playlistId, { name: "IDs", mode: "once_per_x_songs", interval: 2, weight: 1, jingleMode: true, enabled: true }, NOW);
    await t.playlists.addTracks(playlistId, [id]);
    const body = await (await t.get("/api/timeline")).json<Timeline>();
    const ids = body.items.map((item) => item.trackId);
    expect(ids.filter((trackId) => trackId !== id).length).toBeGreaterThan(ids.length / 2);
    expect(ids).toContain(id);
  });

  it("reads many sequential playlists in few queries and continues each after its cursor", async () => {
    const t = build();
    const ids = [await t.addTrack(1), await t.addTrack(2), await t.addTrack(3)];
    const cursors = [];
    for (let n = 0; n < 40; n += 1) {
      const playlistId = `00000000-0000-0000-0001-${String(n).padStart(12, "0")}`;
      await t.playlists.create(playlistId, { name: `P${n}`, mode: "sequential", interval: null, weight: 1, jingleMode: false, enabled: true }, NOW);
      await t.playlists.addTracks(playlistId, ids);
      cursors.push({ playlistId, after: n === 0 ? { position: (await t.playlists.tracks(playlistId, { limit: 10 }))[1]!.position, trackId: ids[1]! } : null });
    }
    const query = vi.spyOn(t.db, "query");
    const rows = await new SqlAutoDjStore(t.db).inOrder(cursors, 2);
    expect(query).toHaveBeenCalledTimes(2);
    const of = (playlistId: string) => rows.filter((row) => row.playlistId === playlistId).map((row) => row.id);
    expect(of(cursors[0]!.playlistId).sort()).toEqual([ids[0], ids[2]].sort());
    expect(of(cursors[39]!.playlistId).sort()).toEqual([ids[0], ids[1]].sort());
  });

  it("still answers with the stored timeline when a refill fails", async () => {
    const t = build();
    await t.addTrack(1);
    const first = await (await t.get("/api/timeline")).json<Timeline>();
    vi.setSystemTime(NOW + 14 * 60_000);
    await t.db.execute("ALTER TABLE playlists RENAME TO playlists_gone");
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await t.get("/api/timeline");
    expect(res.status).toBe(200);
    expect((await res.json<Timeline>()).items.at(-1)).toEqual(first.items.at(-1));
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
  });
});


describe("a DJ changing the queue", () => {
  const command = (type: string, payload: unknown) =>
    ({ version: 1, channelId: "default", sessionId: "s", seq: 1, sentAtUtcMs: NOW, actorId: "dj", type, payload }) as unknown as Parameters<AutoDjRuntime["change"]>[1];

  it("skips the track on air and puts an added one next, for everyone who reads the timeline", async () => {
    const t = build();
    await t.addTrack(1);
    await t.addTrack(2);
    const jingle = await t.addTrack(3, true);
    const runtime = createAutoDjRuntime(t.services, null, createPlayHistory(t.services));
    const before = await (await t.get("/api/timeline")).json<Timeline>();
    vi.setSystemTime(NOW + 30_000);
    await runtime.change("default", command("autodj.skip", {}), 6_000);
    const skipped = await (await t.get("/api/timeline")).json<Timeline>();
    expect(skipped.items[0]?.itemId).toBe(before.items[0]?.itemId);
    expect(skipped.items[0]!.durationMs).toBeLessThan(before.items[0]!.durationMs);
    expect(skipped.items[1]?.startUtcMs).toBe(NOW + 36_000);

    await runtime.change("default", command("autodj.queue", { trackId: jingle, position: "next" }), 6_000);
    const queued = await (await t.get("/api/timeline")).json<Timeline>();
    expect(queued.items[1]?.trackId).toBe(jingle);
    // The history follows: what was moved off or retimed is not listed when its old time comes.
    const noted = async () => (await t.db.query<{ started_at_utc_ms: number; track_id: string }>("SELECT started_at_utc_ms, track_id FROM play_history ORDER BY started_at_utc_ms")).rows;
    expect((await noted()).map((row) => [row.started_at_utc_ms, row.track_id])).toEqual(queued.items.map((item) => [item.startUtcMs, item.trackId]));
    await runtime.change("default", command("autodj.remove", { itemId: queued.items[1]!.itemId }), 6_000);
    expect((await (await t.get("/api/timeline")).json<Timeline>()).items[1]?.trackId).not.toBe(jingle);
  });

  it("drops a deleted track from what is still to come, and closes the gap", async () => {
    const t = build();
    await t.addTrack(1);
    await t.addTrack(2);
    await t.addTrack(3);
    const runtime = createAutoDjRuntime(t.services, null, createPlayHistory(t.services));
    const before = await (await t.get("/api/timeline")).json<Timeline>();
    const gone = before.items[1]!.trackId;
    await runtime.drop!([gone]);
    const after = await (await t.get("/api/timeline")).json<Timeline>();
    // What is already playing is left to the player; nothing later is that track.
    expect(after.items[0]?.itemId).toBe(before.items[0]?.itemId);
    expect(after.items.slice(1).map((item) => item.trackId)).not.toContain(gone);
  });

  it("keeps a track of a Jingle Mode playlist unnamed when a DJ queues it", async () => {
    const t = build();
    const id = await t.addTrack(1);
    await t.db.execute("INSERT INTO playlists (id, name, mode, weight, jingle_mode, enabled, created_at_utc_ms) VALUES ('p', 'IDs', 'general', 1, 1, 1, 1)");
    await t.db.execute("INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES ('p', ?, 0)", [id]);
    expect(await new SqlAutoDjStore(t.db).track(id)).toMatchObject({ isJingle: true });
  });

  it("pauses the music while the show is live, resumes it, and ends a pause the show left behind", async () => {
    const t = build();
    await t.addTrack(1);
    await t.addTrack(2);
    let live = true;
    const studioSessions = { sync: () => Promise.resolve({ status: "ok", live }) } as unknown as NonNullable<typeof t.services.studioSessions>;
    const runtime = createAutoDjRuntime({ ...t.services, studioSessions }, null, createPlayHistory(t.services));
    const before = await runtime.timeline("default");
    vi.setSystemTime(NOW + 30_000);
    await runtime.change("default", command("autodj.pause", {}), 6_000);
    expect(await runtime.queue("default", 6_000)).toMatchObject({ paused: true, pausing: true });
    vi.setSystemTime(NOW + 600_000);
    const paused = await runtime.timeline("default");
    expect(paused).toMatchObject({ paused: true, items: [] });
    expect(await runtime.queue("default", 6_000)).toMatchObject({ paused: true, serverTimeUtcMs: NOW + 36_000 });

    await runtime.change("default", command("autodj.resume", {}), 6_000);
    const resumed = await runtime.timeline("default");
    expect(resumed.paused).toBeUndefined();
    expect(resumed.items[0]).toMatchObject({ trackId: before.items[0]!.trackId, startUtcMs: NOW + 606_000, cueInMs: 36_000 });
    // The paused track stays in the history once, where it first played.
    const noted = (await t.db.query<{ started_at_utc_ms: number }>("SELECT started_at_utc_ms FROM play_history WHERE track_id = ?", [before.items[0]!.trackId])).rows;
    const startedAt = noted.map((row) => row.started_at_utc_ms);
    expect(startedAt).toContain(NOW);
    expect(startedAt).not.toContain(NOW + 606_000);

    vi.setSystemTime(NOW + 610_000);
    await runtime.change("default", command("autodj.pause", {}), 0);
    live = false;
    vi.setSystemTime(NOW + 900_000);
    // Two listeners ask at once and the second is slower to learn the show is over: it must not restart the track.
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let asked = 0;
    const slowSessions = {
      sync: async () => {
        if ((asked += 1) > 1) {
          await gate;
          vi.setSystemTime(NOW + 960_000);
        }
        return { status: "ok", live };
      },
    } as unknown as typeof studioSessions;
    const racing = createAutoDjRuntime({ ...t.services, studioSessions: slowSessions }, null, createPlayHistory(t.services));
    const first = racing.timeline("default");
    const second = racing.timeline("default");
    const after = await first;
    release();
    expect(after.paused).toBeUndefined();
    expect(after.items[0]?.startUtcMs).toBe(NOW + 900_000);
    expect((await second).items[0]?.itemId).toBe(after.items[0]?.itemId);
  });

  it("changes nothing for a track that has gone", async () => {
    const t = build();
    await t.addTrack(1);
    const runtime = createAutoDjRuntime(t.services, null, createPlayHistory(t.services));
    await t.get("/api/timeline");
    const stored = await rows(t);
    await runtime.change("default", command("autodj.queue", { trackId: "missing", position: "next" }), 6_000);
    expect(await rows(t)).toEqual(stored);
  });
});

describe("the DJ's queue", () => {
  it("lists what is on and next with jingles named, and marks what can still change", async () => {
    const t = build();
    await t.addTrack(1);
    await t.addTrack(2);
    const runtime = createAutoDjRuntime(t.services, null, createPlayHistory(t.services));
    await t.get("/api/timeline");
    vi.setSystemTime(NOW + 30_000);
    const queue = await runtime.queue("default", 12_000);
    expect(queue.serverTimeUtcMs).toBe(NOW + 30_000);
    expect(queue.items[0]).toMatchObject({ startUtcMs: NOW, changeable: false });
    expect(queue.items[0]?.title).toMatch(/^Song \d$/);
    expect(queue.items.slice(1).every((item) => item.changeable)).toBe(true);
  });

  it("is for signed-in DJs only", async () => {
    const t = build();
    expect((await t.get("/api/studio/queue?channelId=default")).status).toBe(401);
  });
});
