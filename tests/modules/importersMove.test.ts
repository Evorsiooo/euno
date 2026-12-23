import type { SourceFile } from "../../modules/importers/model/source";
import { bringTrack } from "../../modules/importers/model/tracks";
import { describe, expect, it, vi } from "vitest";
import { sender, type Send } from "../../modules/importers/model/api";
import { hoursOf, nextOn, planDjs, planPlaylists } from "../../modules/importers/model/mapping";
import { migrate, type MigrateDeps } from "../../modules/importers/model/migrate";
import { apiBase, readFile, readPlaylist, readStreamer, sourceClient, SourceError, type SourceStation } from "../../modules/importers/model/source";

const LIMITS = { maxNameLength: 100, maxWeight: 25, maxOncePerSongs: 100, maxOncePerMinutes: 1_440 };
const playlist = (extra: object) => readPlaylist({ id: 1, name: "Mix", type: "default", source: "songs", order: "shuffle", is_enabled: true, weight: 3, ...extra });
const slot = (start: number, end: number, days: number[] = [1]) => ({ start_time: start, end_time: end, days });

function waiting() {
  const ids = new Set<string>();
  return { has: (id: string) => ids.has(id), set: (id: string, on: boolean) => void (on ? ids.add(id) : ids.delete(id)) };
}

describe("AzuraCast's playlists here", () => {
  it("keeps the mode, the weight, the jingle mark and the times", () => {
    const { planned, notes } = planPlaylists(
      [playlist({ schedule_items: [slot(2200, 200, [5, 7])] }), playlist({ id: 2, name: "Ids", type: "once_per_x_songs", play_per_songs: 4, is_jingle: true }), playlist({ id: 3, name: "Set", order: "sequential" })],
      LIMITS,
    );
    expect(planned[0]?.draft).toEqual({ name: "Mix", mode: "general", interval: null, weight: 3, jingleMode: false, enabled: true, hours: { days: [0, 5], windows: [{ fromMinute: 1_320, toMinute: 120 }], fromDate: null, toDate: null } });
    expect(planned[1]?.draft).toMatchObject({ mode: "once_per_x_songs", interval: 4, jingleMode: true });
    expect(planned[2]?.draft.mode).toBe("sequential");
    expect(notes).toEqual([]);
  });

  it("switches off what it cannot copy and says so, and leaves out streams", () => {
    const { planned, notes } = planPlaylists([playlist({ type: "custom" }), playlist({ id: 2, name: "Relay", source: "remote_url" }), playlist({ id: 3, name: "Odd", schedule_items: [slot(900, 900)] })], LIMITS);
    expect(planned.map((p) => [p.draft.name, p.draft.enabled])).toEqual([["Mix", false], ["Odd", false]]);
    expect(notes).toHaveLength(3);
  });

  it("joins several times only when nothing is added by joining them", () => {
    const items = (list: object[]) => playlist({ schedule_items: list }).schedule;
    expect(hoursOf(items([slot(900, 1000, [1]), slot(900, 1000, [2])]))).toMatchObject({ days: [1, 2] });
    expect(hoursOf(items([slot(900, 1000), slot(1400, 1500)]))).toMatchObject({ windows: [{ fromMinute: 540, toMinute: 600 }, { fromMinute: 840, toMinute: 900 }] });
    expect(hoursOf(items([slot(900, 1000, [1]), slot(1400, 1500, [2])]))).toBe("no");
  });

  it("turns a DJ's times into one weekly show per day", () => {
    // 2026-12-23 is a Wednesday.
    expect(nextOn(3, "2026-12-23")).toBe("2026-12-23");
    expect(nextOn(1, "2026-12-23")).toBe("2026-12-28");
    const streamers = [readStreamer({ streamer_username: "Sam", display_name: "Sam's hour", schedule_items: [slot(2330, 30, [3, 4])] }), readStreamer({ streamer_username: "old", is_active: false })];
    const { djs, notes } = planDjs(streamers, "2026-12-23");
    expect(djs).toEqual([
      { username: "sam", shows: [3, 4].map((day) => ({ username: "sam", title: "Sam's hour", startDate: day === 3 ? "2026-12-23" : "2026-12-24", startTime: "23:30", durationMinutes: 60, untilDate: null })) },
    ]);
    expect(notes).toEqual(['DJ "old" was switched off there, so no account was made.']);
  });

  it("takes only an address a secure page may call", () => {
    expect(apiBase("radio.example.com/", true)).toBe("https://radio.example.com/api");
    expect(apiBase("https://example.com/radio/api", true)).toBe("https://example.com/radio/api");
    expect(apiBase("http://radio.example.com", true)).toBeNull();
    expect(apiBase("not a url", true)).toBeNull();
  });
});

describe("reading AzuraCast", () => {
  const options = { base: "https://a.test/api", key: "secret", signal: new AbortController().signal, pageSize: 2, requestSeconds: 5, downloadSeconds: 5 };

  it("reads every page with the key, and goes on without what the key may not see", async () => {
    const asked: string[] = [];
    const fetcher = vi.fn(async (url: string, init: RequestInit) => {
      asked.push(url.replace("https://a.test/api", ""));
      expect(new Headers(init.headers).get("x-api-key")).toBe("secret");
      expect(init.credentials).toBe("omit");
      if (url.includes("/streamers")) return new Response("{}", { status: 403 });
      if (url.includes("/files")) return Response.json({ rows: [{ id: url.endsWith("current=1") ? 1 : 2 }], total_pages: 2 });
      if (url.includes("/playlists")) return Response.json([{ id: 9, order: "sequential", source: "songs" }]);
      if (url.includes("/order")) return Response.json([{ media: { id: 2 } }, { media: { id: 1 } }]);
      return Response.json({ name: "Old", timezone: "Europe/Paris" });
    });
    const station = await sourceClient({ ...options, fetch: fetcher }).station("old");
    expect(station).toMatchObject({ name: "Old", timeZone: "Europe/Paris", streamers: null });
    expect(station.files.map((file) => file.id)).toEqual([1, 2]);
    expect(station.orders.get(9)).toEqual([2, 1]);
    expect(asked).toContain("/station/old/files?rowCount=2&current=2");
  });

  it("names why it failed", async () => {
    const failing = (fetcher: () => Promise<Response>) => sourceClient({ ...options, fetch: fetcher }).station("x");
    await expect(failing(async () => new Response("", { status: 401 }))).rejects.toEqual(new SourceError("refused"));
    await expect(failing(async () => Promise.reject(new TypeError("cors")))).rejects.toMatchObject({ problem: "unreachable" });
  });
});

describe("a move", () => {
  const station: SourceStation = {
    name: "Old",
    timeZone: "Europe/Paris",
    playlists: [playlist({ id: 7, name: "Mix" })],
    files: [
      readFile({ id: 1, path: "a/one.mp3", title: "One", artist: "A", lyrics: "[00:01.00]hi", extra_metadata: { cue_in: 1.5 }, playlists: [{ id: 7 }] }),
      readFile({ id: 2, path: "two.mp3", playlists: [{ id: 7 }] }),
      readFile({ id: 3, path: "bad.xyz" }),
    ],
    streamers: [readStreamer({ streamer_username: "sam", schedule_items: [slot(900, 1000, [1])] })],
    orders: new Map(),
  };

  function rig() {
    const calls: [string, string, unknown?][] = [];
    let made = false;
    const reply = (body: unknown, status = 200) => ({ status, body });
    const send: Send = async (method, path, body) => {
      calls.push([method, path, body]);
      if (path.startsWith("/api/admin/settings/station")) return reply({ settings: { name: "New", timeZone: "UTC" } });
      if (path.startsWith("/api/admin/library?")) return reply({ limits: { maxTagLength: 200 }, tracks: [{ id: "t1", title: "one", artist: "", album: "", durationMs: 100_000, cues: { startMs: 0, introMs: null, outroMs: null, endMs: 99_000 }, isJingle: false, allowLoopMix: false }] });
      if (path === "/api/admin/playlists") return reply({ playlists: [], limits: { ...LIMITS, maxTracksPerChange: 1 } });
      if (path === "/api/admin/playlists/save") return reply({ id: "p1" });
      if (path === "/api/modules/lyrics/track") return reply(null, 404);
      if (path === "/api/auth/rules") return reply({ rules: { passwordMinLength: 8, passwordMaxLength: 100 } });
      if (path.startsWith("/api/admin/users?")) return reply({ users: made && path.includes("role=dj") ? [{ username: "sam", id: "u1" }] : [], next: null });
      if (path === "/api/admin/users") made = true;
      if (path === "/api/admin/schedule") return reply({ shows: [] });
      return reply({ ok: true });
    };
    const deps: MigrateDeps = {
      send,
      signal: new AbortController().signal,
      pending: waiting(),
      atOnce: 2,
      today: "2026-12-23",
      useTimeZone: true,
      progress: () => {},
      download: async () => new Blob(["x"]),
      add: async (file) => (file.name === "bad.xyz" ? { failed: "File type not supported." } : { trackId: file.name === "one.mp3" ? "t1" : "t2", added: file.name === "one.mp3" }),
    };
    return { deps, calls, sent: (path: string) => calls.filter((call) => call[0] !== "GET" && call[1] === path).map((call) => call[2]) };
  }

  it("keeps words already here", async () => {
    const t = rig();
    const send: Send = (method, path, body) =>
      path.startsWith("/api/modules/lyrics/track") ? Promise.resolve({ status: 200, body: { source: "file", lines: [{ atMs: 0, text: "mine" }] } }) : t.deps.send(method, path, body);
    await migrate({ ...t.deps, send }, station);
    expect(t.sent("/api/modules/lyrics/track")).toEqual([]);
  });

  it("brings songs, cues, the playlist, the DJ and the time, and reports the rest", async () => {
    const t = rig();
    const report = await migrate(t.deps, station);
    expect(report).toMatchObject({ added: 1, already: 1, failed: 1, playlists: 1, accounts: 1, shows: 1 });
    expect(t.sent("/api/admin/settings/station")).toEqual([{ name: "New", timeZone: "Europe/Paris" }]);
    expect(t.sent("/api/admin/library/edit")).toEqual([{ id: "t1", title: "One", artist: "A", album: "", cues: { startMs: 1_500, introMs: null, outroMs: null, endMs: 99_000 }, isJingle: false, allowLoopMix: false }]);
    expect(t.sent("/api/admin/playlists/tracks/add")).toEqual([{ id: "p1", trackIds: ["t1"] }, { id: "p1", trackIds: ["t2"] }]);
    expect(t.sent("/api/admin/schedule/save")).toEqual([expect.objectContaining({ djIds: ["u1"], startDate: "2026-12-28", startTime: "09:00", durationMinutes: 60, repeat: "weekly" })]);
    expect(report.notes).toContain('Song "bad.xyz" was not added. File type not supported.');
    expect(report.notes).toContain("Lyrics were not copied. Turn the Lyrics module on and move again to add them.");
  });

  it("waits and asks again when the station is asked too often", async () => {
    vi.useFakeTimers();
    let n = 0;
    const send = sender(new AbortController().signal, 2, async () => (++n === 1 ? new Response("{}", { status: 429, headers: { "retry-after": "3" } }) : Response.json({ ok: true })));
    const answer = send("GET", "/x");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await answer).toEqual({ status: 200, body: { ok: true } });
    vi.useRealTimers();
  });
});

describe("cue points", () => {
  const track = (title: string) => ({ id: "t", title, artist: "", album: "", durationMs: 7_000, cues: { startMs: 0, introMs: 0, outroMs: 7_000, endMs: 7_000 } });
  const file = { path: "a.mp3", title: "A long title", artist: "", album: "", cueIn: 0.5, cueOut: 6.5, nextStart: null } as SourceFile;

  function one(added: boolean, pending = waiting(), answer = 200) {
    const sent: unknown[] = [];
    const send: Send = (method, _path, body) => {
      if (method === "GET") return Promise.resolve({ status: 200, body: { limits: { maxTagLength: 6 }, tracks: [track("a")] } });
      sent.push(body);
      return Promise.resolve({ status: answer, body: {} });
    };
    const run = bringTrack({ download: () => Promise.resolve(new Blob(["x"])), add: () => Promise.resolve({ trackId: "t", added }), send, pending, signal: new AbortController().signal }, file);
    return { run, sent };
  }

  it("moves a measured point left outside AzuraCast's cues inside them, and shortens a long tag", async () => {
    const t = one(true);
    await t.run;
    expect(t.sent).toMatchObject([{ title: "A long", cues: { startMs: 500, introMs: 500, outroMs: 6_500, endMs: 6_500 } }]);
  });

  it("finishes on the next run a song whose details did not arrive, and leaves others alone", async () => {
    const pending = waiting();
    await one(true, pending, 0).run;
    const again = one(false, pending);
    await again.run;
    expect(again.sent).toHaveLength(1);
    const third = one(false, pending);
    await third.run;
    expect(third.sent).toEqual([]);
  });
});
