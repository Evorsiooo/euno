import { describe, expect, it } from "vitest";
import { SqlLibraryStore, SqlTrashStore } from "../../platform/adapters/library";
import { SqlPlaylistStore } from "../../platform/adapters/playlists";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { cleanDraft } from "../../worker/playlists";
import { SETTINGS_GROUPS } from "../../platform/settings";
import { makeServices } from "./support/services";

const SESSION = "euno-session-secret-0123456789abcdef";
const SETUP = "my setup code";
const PASSWORD = "a long enough password";
const NO_CUES = { startMs: null, introMs: null, outroMs: null, endMs: null };
const LIMITS = SETTINGS_GROUPS.playlists.defaults;

function build() {
  const services = makeServices();
  const db = services.usage.database;
  const library = new SqlLibraryStore(db);
  const store = new SqlPlaylistStore(db);
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: SESSION, SETUP_CODE: SETUP }));
  const call = (method: string, path: string, cookie: string | undefined, body?: unknown) =>
    app.request(`https://euno.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...(cookie === undefined ? {} : { cookie }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const track = async (n: number) => {
    const id = `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
    await db.execute("INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES (?, 'main', ?, ?, 10, 'audio/mpeg', 1, 1)", [`obj-${n}`, `audio/${n}`, `hash-${n}`]);
    await library.add({ id, storedObjectId: `obj-${n}`, title: `Song ${n}`, artist: "Artist", album: "Album", durationMs: 200_000, bpm: null, energy: null, camelotKey: null, beatOffsetMs: null, integratedLufs: null, cues: NO_CUES, isJingle: n === 9, allowLoopMix: false, createdAtUtcMs: 1_000 + n });
    return id;
  };
  return { services, call, store, library, track, db };
}
type Built = ReturnType<typeof build>;
const cookieOf = (res: Response): string => (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
const adminCookie = async (t: Built) => cookieOf(await t.call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
const draft = (extra: Record<string, unknown> = {}) => ({ name: "Morning mix", mode: "general", interval: null, weight: 1, jingleMode: false, enabled: true, ...extra });
const save = async (t: Built, cookie: string, body: Record<string, unknown>) => t.call("POST", "/api/admin/playlists/save", cookie, body);
const create = async (t: Built, cookie: string, extra: Record<string, unknown> = {}) => (await (await save(t, cookie, draft(extra))).json<{ id: string }>()).id;
const tracksOf = async (t: Built, cookie: string, id: string, query = "") =>
  (await t.call("GET", `/api/admin/playlists/tracks?id=${id}${query}`, cookie)).json<{ tracks: { id: string; title: string; position: number }[]; next: string | null }>();

describe("Playlist routes", () => {
  it("needs a signed-in admin", async () => {
    const t = build();
    expect((await t.call("GET", "/api/admin/playlists", undefined)).status).toBe(401);
    expect((await save(t, "", draft())).status).toBe(401);
  });

  it("creates, lists and changes a playlist", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const empty = await (await t.call("GET", "/api/admin/playlists", admin)).json<{ playlists: unknown[]; limits: { maxNameLength: number } }>();
    expect(empty.playlists).toEqual([]);
    expect(empty.limits.maxNameLength).toBe(LIMITS.maxNameLength);
    const id = await create(t, admin, { name: "  Morning mix  ", mode: "once_per_x_songs", interval: 5, weight: 3, jingleMode: true });
    const after = await (await t.call("GET", "/api/admin/playlists", admin)).json<{ playlists: Record<string, unknown>[] }>();
    expect(after.playlists).toEqual([expect.objectContaining({ id, name: "Morning mix", mode: "once_per_x_songs", interval: 5, weight: 3, jingleMode: true, enabled: true, trackCount: 0, totalDurationMs: 0 })]);
    expect((await save(t, admin, { id, ...draft({ name: "Evening", enabled: false }) })).status).toBe(200);
    expect((await t.store.get(id))).toEqual(expect.objectContaining({ name: "Evening", mode: "general", interval: null, enabled: false }));
  });

  it("refuses values outside the admin's limits and ones that do not fit the mode", async () => {
    const t = build();
    const admin = await adminCookie(t);
    for (const bad of [
      { name: "   " },
      { name: "x".repeat(LIMITS.maxNameLength + 1) },
      { weight: 0 },
      { weight: LIMITS.maxWeight + 1 },
      { mode: "once_per_x_songs", interval: null },
      { mode: "once_per_x_songs", interval: 1 },
      { mode: "once_per_x_songs", interval: LIMITS.maxOncePerSongs + 1 },
      { mode: "once_per_x_minutes", interval: 0 },
      { mode: "once_per_x_minutes", interval: LIMITS.maxOncePerMinutes + 1 },
      { mode: "nonsense" },
    ]) {
      expect((await save(t, admin, draft(bad))).status).toBe(400);
    }
    expect((await save(t, admin, draft({ mode: "once_per_x_minutes", interval: LIMITS.maxOncePerMinutes }))).status).toBe(200);
    expect((await save(t, admin, { ...draft(), extra: 1 })).status).toBe(400);
    expect((await save(t, admin, { id: "00000000-0000-0000-0000-000000000099", ...draft() })).status).toBe(404);
  });

  it("drops the number for modes that have none, and keeps the fallback on", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await create(t, admin, { mode: "sequential", interval: 7, enabled: false });
    expect((await t.store.get(id))?.interval).toBeNull();
    const fallback = await create(t, admin, { name: "Safety", mode: "fallback", enabled: false });
    expect((await t.store.get(fallback))?.enabled).toBe(true);
  });

  it("allows one fallback only", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const first = await create(t, admin, { name: "Safety", mode: "fallback" });
    expect((await save(t, admin, draft({ name: "Second", mode: "fallback" }))).status).toBe(409);
    const other = await create(t, admin, { name: "Other" });
    expect((await save(t, admin, { id: other, ...draft({ name: "Other", mode: "fallback" }) })).status).toBe(409);
    // The fallback itself can be saved again, and give up its place.
    expect((await save(t, admin, { id: first, ...draft({ name: "Safety", mode: "fallback" }) })).status).toBe(200);
    expect((await save(t, admin, { id: first, ...draft({ name: "Safety" }) })).status).toBe(200);
    expect((await save(t, admin, { id: other, ...draft({ name: "Other", mode: "fallback" }) })).status).toBe(200);
  });

  it("the database itself refuses a second fallback", async () => {
    const t = build();
    await t.store.create("a", { name: "A", mode: "fallback", interval: null, weight: 1, jingleMode: false, enabled: true }, 1);
    await expect(t.db.execute("INSERT INTO playlists (id, name, mode, weight, jingle_mode, enabled, created_at_utc_ms) VALUES ('b', 'B', 'fallback', 1, 0, 1, 1)")).rejects.toThrow();
  });

  it("stops at the admin's playlist limit", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.call("PUT", "/api/admin/settings/playlists", admin, { ...LIMITS, maxPlaylists: 2 });
    await create(t, admin, { name: "A" });
    await create(t, admin, { name: "B" });
    expect((await save(t, admin, draft({ name: "C" }))).status).toBe(409);
  });

  it("adds tracks in order, skips repeats and unknown tracks, and pages", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await create(t, admin);
    const ids = [await t.track(1), await t.track(2), await t.track(3)];
    const add = (trackIds: string[]) => t.call("POST", "/api/admin/playlists/tracks/add", admin, { id, trackIds });
    expect(await (await add([ids[2] as string, ids[0] as string, "00000000-0000-0000-0000-0000000000aa"])).json()).toEqual({ ok: true, added: 2 });
    expect(await (await add([ids[0] as string, ids[1] as string])).json()).toEqual({ ok: true, added: 1 });
    expect((await tracksOf(t, admin, id)).tracks.map((x) => x.title)).toEqual(["Song 3", "Song 1", "Song 2"]);
    await t.call("PUT", "/api/admin/settings/playlists", admin, { ...LIMITS, trackPageSize: 2 });
    const first = await tracksOf(t, admin, id);
    expect(first.tracks.map((x) => x.title)).toEqual(["Song 3", "Song 1"]);
    const second = await tracksOf(t, admin, id, `&after=${first.next}`);
    expect(second.tracks.map((x) => x.title)).toEqual(["Song 2"]);
    expect(second.next).toBeNull();
    const list = await (await t.call("GET", "/api/admin/playlists", admin)).json<{ playlists: { trackCount: number }[] }>();
    expect(list.playlists[0]?.trackCount).toBe(3);
  });

  it("refuses too many tracks in one change or in total, and an unknown playlist", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await create(t, admin);
    const a = await t.track(1);
    const b = await t.track(2);
    await t.call("PUT", "/api/admin/settings/playlists", admin, { ...LIMITS, maxTracksPerChange: 1, maxTracksPerPlaylist: 1 });
    const add = (trackIds: string[], to = id) => t.call("POST", "/api/admin/playlists/tracks/add", admin, { id: to, trackIds });
    expect((await add([a, b])).status).toBe(400);
    expect((await add([a])).status).toBe(200);
    expect((await add([b])).status).toBe(409);
    expect((await add([a], "00000000-0000-0000-0000-000000000099")).status).toBe(404);
    expect((await t.call("POST", "/api/admin/playlists/tracks/remove", admin, { id, trackIds: [a, b] })).status).toBe(400);
  });

  it("removes tracks, and a deleted Library track leaves every playlist", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await create(t, admin);
    const ids = [await t.track(1), await t.track(2), await t.track(3)];
    await t.call("POST", "/api/admin/playlists/tracks/add", admin, { id, trackIds: ids });
    expect((await t.call("POST", "/api/admin/playlists/tracks/remove", admin, { id, trackIds: [ids[0]] })).status).toBe(200);
    await t.call("POST", "/api/admin/library/delete", admin, { ids: [ids[1]] });
    expect((await tracksOf(t, admin, id)).tracks.map((x) => x.title)).toEqual(["Song 3"]);
    const list = await (await t.call("GET", "/api/admin/playlists", admin)).json<{ playlists: { trackCount: number }[] }>();
    expect(list.playlists[0]?.trackCount).toBe(1);
  });

  it("moves a track up and down and stops at the ends", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await create(t, admin, { mode: "sequential" });
    const ids = [await t.track(1), await t.track(2), await t.track(3)] as string[];
    await t.call("POST", "/api/admin/playlists/tracks/add", admin, { id, trackIds: ids });
    const move = async (trackId: string, direction: string) => (await t.call("POST", "/api/admin/playlists/tracks/move", admin, { id, trackId, direction })).json<{ moved: boolean }>();
    expect((await move(ids[2] as string, "up")).moved).toBe(true);
    expect((await tracksOf(t, admin, id)).tracks.map((x) => x.title)).toEqual(["Song 1", "Song 3", "Song 2"]);
    expect((await move(ids[0] as string, "up")).moved).toBe(false);
    expect((await move(ids[1] as string, "down")).moved).toBe(false);
    expect((await move(ids[0] as string, "down")).moved).toBe(true);
    expect((await tracksOf(t, admin, id)).tracks.map((x) => x.title)).toEqual(["Song 3", "Song 1", "Song 2"]);
    expect((await t.call("POST", "/api/admin/playlists/tracks/move", admin, { id: "00000000-0000-0000-0000-000000000099", trackId: ids[0], direction: "up" })).status).toBe(404);
  });

  it("moves a track even when two tracks share a position", async () => {
    const t = build();
    const id = "00000000-0000-0000-0000-0000000000f1";
    await t.store.create(id, { name: "P", mode: "sequential", interval: null, weight: 1, jingleMode: false, enabled: true }, 1);
    const [a, b] = [await t.track(1), await t.track(2)] as [string, string];
    await t.db.execute("INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (?, ?, 5), (?, ?, 5)", [id, a, id, b]);
    expect(await t.store.moveTrack(id, b, "up")).toBe(true);
    expect((await t.store.tracks(id, { limit: 10 })).map((x) => x.title)).toEqual(["Song 2", "Song 1"]);
  });

  it("deletes a playlist and keeps its tracks in the Library", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await create(t, admin);
    const a = await t.track(1);
    await t.call("POST", "/api/admin/playlists/tracks/add", admin, { id, trackIds: [a] });
    expect((await t.call("POST", "/api/admin/playlists/delete", admin, { id })).status).toBe(200);
    expect((await t.call("POST", "/api/admin/playlists/delete", admin, { id })).status).toBe(404);
    expect(await t.library.get(a)).not.toBeNull();
    expect((await t.call("GET", `/api/admin/playlists/tracks?id=${id}`, admin)).status).toBe(404);
    expect((await t.db.query("SELECT 1 FROM playlist_tracks")).rows).toEqual([]);
  });

  it("lists the playlist names of each track for the Library", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const a = await create(t, admin, { name: "Beta" });
    const b = await create(t, admin, { name: "Alpha" });
    const [one, two] = [await t.track(1), await t.track(2)] as [string, string];
    await t.call("POST", "/api/admin/playlists/tracks/add", admin, { id: a, trackIds: [one] });
    await t.call("POST", "/api/admin/playlists/tracks/add", admin, { id: b, trackIds: [one] });
    const names = await t.store.namesForTracks([one, two]);
    expect(names.get(one)).toEqual(["Alpha", "Beta"]);
    expect(names.has(two)).toBe(false);
    expect((await t.store.namesForTracks([])).size).toBe(0);
  });

  it("knows whether a track is in a playlist with Jingle Mode on", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const quiet = await create(t, admin, { name: "Idents", jingleMode: true });
    const plain = await create(t, admin, { name: "Songs" });
    const [one, two] = [await t.track(1), await t.track(2)] as [string, string];
    await t.call("POST", "/api/admin/playlists/tracks/add", admin, { id: quiet, trackIds: [one] });
    await t.call("POST", "/api/admin/playlists/tracks/add", admin, { id: plain, trackIds: [one, two] });
    expect([await t.store.inJingleMode(one), await t.store.inJingleMode(two)]).toEqual([true, false]);
  });

  it("looks up names for more tracks than one query may carry", async () => {
    const t = build();
    const id = "00000000-0000-0000-0000-0000000000f2";
    await t.store.create(id, { name: "Big", mode: "general", interval: null, weight: 1, jingleMode: false, enabled: true }, 1);
    const ids: string[] = [];
    for (let n = 1; n <= 130; n += 1) ids.push(await t.track(n));
    await t.store.addTracks(id, ids.slice(0, 100));
    const names = await t.store.namesForTracks(ids);
    expect(names.size).toBe(100);
    expect(names.get(ids[99] as string)).toEqual(["Big"]);
    expect(names.has(ids[100] as string)).toBe(false);
  });

  it("answers 404 for an unknown playlist and 400 for a bad continue marker", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const none = "00000000-0000-0000-0000-000000000099";
    const one = await t.track(1);
    for (const path of ["add", "remove"]) expect((await t.call("POST", `/api/admin/playlists/tracks/${path}`, admin, { id: none, trackIds: [one] })).status).toBe(404);
    expect((await t.call("POST", "/api/admin/playlists/delete", admin, { id: none })).status).toBe(404);
    const id = await create(t, admin);
    expect((await t.call("GET", `/api/admin/playlists/tracks?id=${id}&after=nonsense`, admin)).status).toBe(400);
  });

  it("removes a deleted track from playlists in the same unit as the delete", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await create(t, admin);
    const a = await t.track(1);
    await t.call("POST", "/api/admin/playlists/tracks/add", admin, { id, trackIds: [a] });
    await new SqlTrashStore(t.db).add([a], Date.now());
    expect((await t.db.query("SELECT 1 FROM playlist_tracks")).rows).toEqual([]);
  });

  it("writes audit entries without values", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await create(t, admin);
    await t.call("POST", "/api/admin/playlists/delete", admin, { id });
    const audit = await (await t.call("GET", "/api/admin/audit", admin)).json<{ entries: { action: string; target: string | null }[] }>();
    expect(audit.entries.map((e) => [e.action, e.target])).toEqual([["playlist.delete", null], ["playlist.save", "Morning mix"]]);
  });
});

describe("cleanDraft", () => {
  const base = { name: "A", mode: "general" as const, interval: null, weight: 1, jingleMode: false, enabled: true };
  it("keeps the edges of every limit and refuses one past them", () => {
    expect(cleanDraft({ ...base, mode: "once_per_x_songs", interval: 2 }, LIMITS)?.interval).toBe(2);
    expect(cleanDraft({ ...base, mode: "once_per_x_songs", interval: 1 }, LIMITS)).toBeNull();
    expect(cleanDraft({ ...base, mode: "once_per_x_minutes", interval: 1 }, LIMITS)?.interval).toBe(1);
    expect(cleanDraft({ ...base, weight: LIMITS.maxWeight }, LIMITS)).not.toBeNull();
    expect(cleanDraft({ ...base, name: "x".repeat(LIMITS.maxNameLength) }, LIMITS)).not.toBeNull();
    expect(cleanDraft({ ...base, mode: "once_per_x_songs", interval: 2.5 }, LIMITS)).toBeNull();
  });
});

describe("When it plays", () => {
  const hours = { days: [1, 2], windows: [{ fromMinute: 1_320, toMinute: 120 }], fromDate: null, toDate: "2027-01-31" };

  it("is saved, kept when a save leaves it out, and cleared with null", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await create(t, admin, { hours });
    expect((await t.store.get(id))?.hours).toEqual(hours);
    expect((await save(t, admin, { id, ...draft({ name: "Renamed" }) })).status).toBe(200);
    expect((await t.store.get(id))?.hours).toEqual(hours);
    expect((await save(t, admin, { id, ...draft({ hours: null }) })).status).toBe(200);
    expect((await t.store.get(id))?.hours).toBeNull();
  });

  it("is refused when it is not valid and dropped for the fallback", async () => {
    const t = build();
    const admin = await adminCookie(t);
    expect((await save(t, admin, draft({ hours: { ...hours, days: [] } }))).status).toBe(400);
    const id = await create(t, admin, { name: "Fallback", mode: "fallback", hours });
    expect((await t.store.get(id))?.hours).toBeNull();
  });
});
