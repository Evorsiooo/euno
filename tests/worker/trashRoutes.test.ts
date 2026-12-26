import { describe, expect, it } from "vitest";
import { SqlTrashStore } from "../../platform/adapters/library";
import { TRASHED_COLUMNS } from "../../platform/adapters/library/SqlLibraryStore";
import { SETTINGS_GROUPS } from "../../platform/settings";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { createTrash } from "../../worker/trash";
import { adminCookie, build, type Built, cookieOf, PASSWORD } from "./support/library";

const DAY = 86_400_000;

type TrashAnswer = { tracks: { id: string; title: string }[]; next: string | null; total: number; bytes: number; keepDays: number };
const trash = async (t: Built, cookie: string, query = "") => (await t.call("GET", `/api/admin/trash${query}`, cookie)).json<TrashAnswer>();
const libraryIds = async (t: Built) => (await t.db.query<{ id: string }>("SELECT id FROM tracks ORDER BY id")).rows.map((row) => row.id);

describe("song trash", () => {
  it("keeps every column of a track, so a new one cannot be lost on restore", async () => {
    const t = build();
    await adminCookie(t);
    const { rows } = await t.db.query<{ name: string }>("SELECT name FROM pragma_table_info('tracks')");
    expect([...TRASHED_COLUMNS].sort()).toEqual(rows.map((row) => row.name).sort());
  });

  it("puts a track back exactly as it was, into the playlists that still exist", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await t.track(1, { bpm: 123.5, isJingle: true, cues: { startMs: 5, introMs: null, outroMs: 900, endMs: 1_000 } });
    for (const list of ["p1", "p2"]) {
      await t.db.execute("INSERT INTO playlists (id, name, mode, created_at_utc_ms) VALUES (?, ?, 'general', 1)", [list, list]);
      await t.db.execute("INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (?, ?, 7)", [list, id]);
    }
    const before = (await t.db.query("SELECT * FROM tracks")).rows[0];
    await t.call("POST", "/api/admin/library/delete", admin, { ids: [id] });
    expect(await libraryIds(t)).toEqual([]);
    const listed = await trash(t, admin);
    expect(listed).toMatchObject({ total: 1, bytes: 10, keepDays: 30, tracks: [{ id, title: "Song 1" }] });
    await t.db.execute("DELETE FROM playlists WHERE id = 'p2'");

    expect((await t.call("POST", "/api/admin/trash/restore", admin, { ids: [id] })).status).toBe(200);
    expect((await t.db.query("SELECT * FROM tracks")).rows[0]).toEqual(before);
    expect((await t.db.query("SELECT playlist_id, position FROM playlist_tracks")).rows).toEqual([{ playlist_id: "p1", position: 7 }]);
    expect((await trash(t, admin)).total).toBe(0);
    expect(t.deleted).toEqual([]);
    // Nothing left to restore.
    expect((await t.call("POST", "/api/admin/trash/restore", admin, { ids: [id] })).status).toBe(404);
  });

  it("pages the trash, newest removal first", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const store = new SqlTrashStore(t.db);
    const ids = [await t.track(1), await t.track(2), await t.track(3)];
    for (const [index, id] of ids.entries()) await store.add([id], 1_000 + index);
    await t.call("PUT", "/api/admin/settings/library", admin, { ...SETTINGS_GROUPS.library.defaults, listPageSize: 2 });
    const first = await trash(t, admin);
    expect(first.tracks.map((x) => x.title)).toEqual(["Song 3", "Song 2"]);
    const second = await trash(t, admin, `?after=${first.next}`);
    expect(second.tracks.map((x) => x.title)).toEqual(["Song 1"]);
    expect(second.next).toBeNull();
  });

  it("empties in batches and says how many are left", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.call("PUT", "/api/admin/settings/trash", admin, { ...SETTINGS_GROUPS.trash.defaults, purgeBatch: 2 });
    const ids = [await t.track(1), await t.track(2), await t.track(3)];
    await t.call("POST", "/api/admin/library/delete", admin, { ids });
    const before = Date.now() + 1;
    const empty = async () => (await (await t.call("POST", "/api/admin/trash/empty", admin, { before })).json<{ removed: number; more: boolean }>());
    expect(await empty()).toMatchObject({ removed: 2, more: true });
    // Removed after the question was asked: it stays.
    const later = await t.track(4);
    await new SqlTrashStore(t.db).add([later], before + 1_000);
    expect(await empty()).toMatchObject({ removed: 1, more: false });
    expect((await t.db.query("SELECT id FROM track_trash")).rows).toEqual([{ id: later }]);
    expect(t.deleted.sort()).toEqual(["main/audio/obj-1", "main/audio/obj-2", "main/audio/obj-3"]);
  });

  it("leaves a restored song and its picture alone when a stale screen deletes it", async () => {
    const t = build();
    await adminCookie(t);
    const store = new SqlTrashStore(t.db);
    const id = await t.track(1);
    await store.add([id], 1);
    await store.restore([id]);
    expect(await store.purge([id], 2, 2)).toEqual({ trackIds: [], unused: [] });
    expect(await libraryIds(t)).toEqual([id]);
  });

  it("is closed to listeners, DJs and visitors", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.call("POST", "/api/admin/users", admin, { username: "djone", password: PASSWORD, role: "dj" });
    const dj = cookieOf(await t.call("POST", "/api/auth/sign-in", undefined, { username: "djone", password: PASSWORD }));
    for (const [method, path, body] of [
      ["GET", "/api/admin/trash", undefined],
      ["POST", "/api/admin/trash/restore", { ids: ["a"] }],
      ["POST", "/api/admin/trash/delete", { ids: ["a"] }],
      ["POST", "/api/admin/trash/empty", { before: 1 }],
    ] as const) {
      expect((await t.call(method, path, dj, body)).status).toBe(403);
      expect((await t.call(method, path, undefined, body)).status).toBe(401);
    }
  });
});

describe("song trash, when songs go for good", () => {
  const rig = async (keepDays: number) => {
    const t = build();
    const admin = await adminCookie(t);
    await t.call("PUT", "/api/admin/settings/trash", admin, { ...SETTINGS_GROUPS.trash.defaults, keepDays });
    const store = new SqlTrashStore(t.db);
    const old = await t.track(1);
    const recent = await t.track(2);
    await store.add([old], Date.now() - 10 * DAY);
    await store.add([recent], Date.now() - DAY);
    return { t, admin, old, recent };
  };

  it("removes what has waited longer than the chosen days when the clean-up runs", async () => {
    const { t, recent } = await rig(7);
    await createTrash(t.services, null).purgeExpired();
    expect((await t.db.query("SELECT id FROM track_trash")).rows).toEqual([{ id: recent }]);
    expect(t.deleted).toEqual(["main/audio/obj-1"]);
  });

  it("is part of every clean-up sweep", async () => {
    const t = build();
    const names: string[] = [];
    createApp({ ...t.services, cleanup: { settingsStore: { load: async () => ({}) as never, save: async () => undefined }, poke: async () => undefined, invalidate: () => undefined, register: (name) => void names.push(name) } }, parseAppConfig({}));
    expect(names).toContain("trash");
  });

  it("keeps everything when the number of days is 0", async () => {
    const { t } = await rig(0);
    await createTrash(t.services, null).purgeExpired();
    expect((await t.db.query("SELECT id FROM track_trash")).rows).toHaveLength(2);
  });
});
