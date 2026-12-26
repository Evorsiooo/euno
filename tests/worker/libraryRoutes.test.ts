import { describe, expect, it } from "vitest";
import { SETTINGS_GROUPS } from "../../platform/settings";
import { cuesAreValid } from "../../worker/library";
import { build, type Built, adminCookie, cookieOf, NO_CUES, PASSWORD } from "./support/library";

const list = async (t: Built, cookie: string, query = "") =>
  (await t.call("GET", `/api/admin/library${query}`, cookie)).json<{
    tracks: { id: string; title: string }[];
    next: string | null;
  }>();

describe("Library routes", () => {
  it("lists newest first in pages and continues from the marker", async () => {
    const t = build();
    const admin = await adminCookie(t);
    for (let n = 1; n <= 5; n += 1) await t.track(n);
    await t.call("PUT", "/api/admin/settings/library", admin, {
      ...SETTINGS_GROUPS.library.defaults,
      listPageSize: 2,
      maxBulkTracks: 50,
    });
    const first = await list(t, admin);
    expect(first.tracks.map((x) => x.title)).toEqual(["Song 5", "Song 4"]);
    const second = await list(t, admin, `?after=${first.next}`);
    expect(second.tracks.map((x) => x.title)).toEqual(["Song 3", "Song 2"]);
    const third = await list(t, admin, `?after=${second.next}`);
    expect(third.tracks.map((x) => x.title)).toEqual(["Song 1"]);
    expect(third.next).toBeNull();
  });

  it("pages correctly through tracks added at the same moment", async () => {
    const t = build();
    const admin = await adminCookie(t);
    for (let n = 1; n <= 5; n += 1) await t.track(n, { createdAtUtcMs: 5_000 });
    await t.call("PUT", "/api/admin/settings/library", admin, {
      ...SETTINGS_GROUPS.library.defaults,
      listPageSize: 2,
      maxBulkTracks: 50,
    });
    const seen: string[] = [];
    let next: string | null = null;
    do {
      const page = await list(t, admin, next === null ? "" : `?after=${next}`);
      seen.push(...page.tracks.map((x) => x.title));
      next = page.next;
    } while (next !== null);
    expect(seen).toEqual(["Song 5", "Song 4", "Song 3", "Song 2", "Song 1"]);
  });

  it("moves the track to the trash and keeps its audio", async () => {
    const t = build(false);
    const admin = await adminCookie(t);
    const id = await t.track(1);
    expect((await t.call("POST", "/api/admin/library/delete", admin, { ids: [id] })).status).toBe(200);
    expect((await list(t, admin)).tracks).toEqual([]);
    expect(t.deleted).toEqual([]);
    expect((await t.db.query("SELECT id FROM stored_objects")).rows).toHaveLength(1);
    expect((await t.db.query("SELECT id FROM track_trash")).rows).toEqual([{ id }]);
  });

  it("searches title, artist and album in any case, treats % and _ as plain letters, and filters jingles", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.track(1, { title: "Blue Monday", artist: "New Order" });
    await t.track(2, { title: "100% Pure_Love", album: "Hits" });
    await t.track(3, { title: "Station ID", isJingle: true });
    expect((await list(t, admin, "?search=blue")).tracks.map((x) => x.title)).toEqual(["Blue Monday"]);
    expect((await list(t, admin, "?search=NEW%20order")).tracks).toHaveLength(1);
    expect((await list(t, admin, "?search=%25")).tracks.map((x) => x.title)).toEqual(["100% Pure_Love"]);
    expect((await list(t, admin, "?search=_")).tracks.map((x) => x.title)).toEqual(["100% Pure_Love"]);
    expect((await list(t, admin, "?search=hits")).tracks).toHaveLength(1);
    expect((await list(t, admin, "?jingle=yes")).tracks.map((x) => x.title)).toEqual(["Station ID"]);
    expect((await list(t, admin, "?jingle=no")).tracks).toHaveLength(2);
    expect((await t.call("GET", `/api/admin/library?search=${"x".repeat(101)}`, admin)).status).toBe(400);
  });

  it("sends only what the screen needs", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.track(1);
    const text = JSON.stringify(await list(t, admin));
    expect(text).not.toMatch(/storedObject|obj-1|artistKey|albumKey/);
  });

  it("edits tags, cues and flags, keeps the comparison keys in step, and records the edit by id", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await t.track(1);
    const cues = {
      startMs: 1_000,
      introMs: 5_000,
      outroMs: 190_000,
      endMs: 199_000,
    };
    const res = await t.call("POST", "/api/admin/library/edit", admin, {
      id,
      title: "  New title ",
      artist: " The ARTIST ",
      album: "",
      cues,
      isJingle: true,
      allowLoopMix: true,
    });
    expect(res.status).toBe(200);
    const track = await t.store.get(id);
    expect(track).toEqual(
      expect.objectContaining({
        title: "New title",
        artist: "The ARTIST",
        artistKey: "the artist",
        albumKey: "",
        cues,
        isJingle: true,
        allowLoopMix: true,
      }),
    );
    const audit = await (await t.call("GET", "/api/admin/audit", admin)).json<{ entries: { action: string; target: string }[] }>();
    expect(audit.entries[0]).toEqual(expect.objectContaining({ action: "library.track_edit", target: id }));
  });

  it("refuses an empty title, a long tag, cues out of order or past the end, and an unknown track", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await t.track(1);
    const body = {
      id,
      title: "T",
      artist: "",
      album: "",
      cues: NO_CUES,
      isJingle: false,
      allowLoopMix: false,
    };
    const edit = (change: object) => t.call("POST", "/api/admin/library/edit", admin, { ...body, ...change });
    expect((await edit({ title: "   " })).status).toBe(400);
    expect((await edit({ artist: "x".repeat(201) })).status).toBe(400);
    expect((await edit({ cues: { ...NO_CUES, startMs: 5_000, endMs: 1_000 } })).status).toBe(400);
    expect((await edit({ cues: { ...NO_CUES, endMs: 200_001 } })).status).toBe(400);
    expect((await edit({ cues: { ...NO_CUES, startMs: -1 } })).status).toBe(400);
    expect((await edit({ id: "11111111-1111-1111-1111-111111111111" })).status).toBe(404);
    expect((await t.store.get(id))?.title).toBe("Song 1");
  });

  it("removes the audio only when the last track that uses it is deleted for good", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const a = await t.track(1);
    const b = await t.track(2, { storedObjectId: "obj-1" });
    const c = await t.track(3);
    expect((await t.call("POST", "/api/admin/library/delete", admin, { ids: [a] })).status).toBe(200);
    expect((await t.call("POST", "/api/admin/trash/delete", admin, { ids: [a] })).status).toBe(200);
    expect(t.deleted).toEqual([]);
    expect((await t.call("POST", "/api/admin/library/delete", admin, { ids: [b, c] })).status).toBe(200);
    expect((await t.call("POST", "/api/admin/trash/delete", admin, { ids: [b, c] })).status).toBe(200);
    expect(t.deleted.sort()).toEqual(["main/audio/obj-1", "main/audio/obj-3"]);
    expect((await t.db.query("SELECT id FROM stored_objects")).rows).toEqual([]);
    expect((await list(t, admin)).tracks).toEqual([]);
    const audit = await (await t.call("GET", "/api/admin/audit", admin)).json<{ entries: { action: string; target: string }[] }>();
    expect(audit.entries.map((e) => [e.action, e.target])).toEqual([
      ["trash.delete", "2"],
      ["library.track_delete", "2"],
      ["trash.delete", "1"],
      ["library.track_delete", "1"],
    ]);
  });

  it("keeps a note of audio the bucket could not delete, and ignores unknown or repeated ids", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const a = await t.track(1);
    t.failDeletes();
    const res = await t.call("POST", "/api/admin/library/delete", admin, {
      ids: [a, a, "11111111-1111-1111-1111-111111111111"],
    });
    expect(res.status).toBe(200);
    expect((await list(t, admin)).tracks).toEqual([]);
    expect((await t.call("POST", "/api/admin/trash/delete", admin, { ids: [a] })).status).toBe(200);
    expect((await t.db.query("SELECT id FROM pending_uploads")).rows).toHaveLength(1);
  });

  it("gives the playlists of each track, marks those a scheduled show plays, and reads one track by id", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const a = await t.track(1);
    const b = await t.track(2);
    await t.db.execute("INSERT INTO playlists (id, name, mode, weight, jingle_mode, enabled, created_at_utc_ms) VALUES ('p', 'Morning', 'general', 1, 0, 1, 1)");
    await t.db.execute("INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES ('p', ?, 1)", [a]);
    type Row = { id: string; playlists: string[]; inShow: boolean };
    const read = async (query: string) => (await (await t.call("GET", `/api/admin/library${query}`, admin)).json<{ tracks: Row[] }>()).tracks;
    expect((await read("")).map((r) => [r.id, r.playlists, r.inShow])).toEqual([[b, [], false], [a, ["Morning"], false]]);
    await t.db.execute("INSERT INTO shows (id, title, description, dj_ids_json, start_date, start_time, duration_minutes, repeat, skip_dates_json, playlist_id, created_at_utc_ms) VALUES ('s', 'Show', '', '[]', '2020-01-01', '10:00', 60, 'weekly', '[]', 'p', 1)");
    expect((await read(`?id=${a}`)).map((r) => [r.id, r.inShow])).toEqual([[a, true]]);
    expect(await read("?id=00000000-0000-0000-0000-000000000000")).toEqual([]);
  });

  it("finds letters outside plain English whatever their case or form", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await t.track(1);
    const edit = { id, title: "\u00c9t\u00e9 \u00e0 Gen\u00e8ve", artist: "BJ\u00d6RK", album: "", cues: { startMs: null, introMs: null, outroMs: null, endMs: null }, isJingle: false, allowLoopMix: false };
    expect((await t.call("POST", "/api/admin/library/edit", admin, edit)).status).toBe(200);
    for (const term of ["\u00e9t\u00e9", "E\u0301TE\u0301", "bj\u00f6rk"]) {
      expect((await (await t.call("GET", `/api/admin/library?search=${encodeURIComponent(term)}`, admin)).json<{ tracks: unknown[] }>()).tracks, term).toHaveLength(1);
    }
  });

  it("refuses more tracks than the bulk setting allows, and bad ids", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.call("PUT", "/api/admin/settings/library", admin, {
      ...SETTINGS_GROUPS.library.defaults,
      listPageSize: 50,
      maxBulkTracks: 2,
    });
    const ids = [1, 2, 3].map((n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`);
    expect((await t.call("POST", "/api/admin/library/delete", admin, { ids })).status).toBe(400);
    expect((await t.call("POST", "/api/admin/library/delete", admin, { ids: ["x"] })).status).toBe(400);
    expect((await t.call("POST", "/api/admin/library/delete", admin, { ids: [] })).status).toBe(400);
  });

  it("is for admins only: nobody signed in gets 401, a DJ gets 403", async () => {
    const t = build();
    const admin = await adminCookie(t);
    expect((await t.call("GET", "/api/admin/library", undefined)).status).toBe(401);
    await t.call("POST", "/api/admin/users", admin, {
      username: "dj1",
      password: PASSWORD,
      role: "dj",
    });
    const dj = cookieOf(
      await t.call("POST", "/api/auth/sign-in", undefined, {
        username: "dj1",
        password: PASSWORD,
      }),
    );
    expect(dj).not.toBe("");
    expect((await t.call("GET", "/api/admin/library", dj)).status).toBe(403);
    expect(
      (
        await t.call("POST", "/api/admin/library/delete", dj, {
          ids: ["00000000-0000-0000-0000-000000000001"],
        })
      ).status,
    ).toBe(403);
  });
});

describe("putting a track back on the air", () => {
  const blocked = async (t: Built, id: string) => (await t.db.query<{ blocked: number }>("SELECT blocked FROM tracks WHERE id = ?", [id])).rows[0]?.blocked;
  const audit = async (t: Built) => (await t.db.query("SELECT action, target FROM audit_log WHERE action = 'library.track_restore'")).rows;

  it("lets an admin put an off-air track back, and records it", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await t.track(1);
    await t.db.execute("UPDATE tracks SET blocked = 1 WHERE id = ?", [id]);
    expect((await t.call("POST", "/api/admin/library/restore", admin, { id })).status).toBe(200);
    expect(await blocked(t, id)).toBe(0);
    expect(await audit(t)).toEqual([{ action: "library.track_restore", target: id }]);
  });

  it("answers 404 for a track that is gone and 400 for anything else in the body", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await t.track(1);
    await t.db.execute("UPDATE tracks SET blocked = 1 WHERE id = ?", [id]);
    const missing = "00000000-0000-0000-0000-000000000999";
    expect((await t.call("POST", "/api/admin/library/restore", admin, { id: missing })).status).toBe(404);
    for (const body of [{}, { id: "nope" }, { id, blocked: true }]) {
      expect((await t.call("POST", "/api/admin/library/restore", admin, body)).status).toBe(400);
    }
    expect(await blocked(t, id)).toBe(1);
    expect(await audit(t)).toEqual([]);
  });

  it("refuses visitors and DJs", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.call("POST", "/api/admin/users", admin, { username: "dj1", password: PASSWORD, role: "dj" });
    const dj = cookieOf(await t.call("POST", "/api/auth/sign-in", undefined, { username: "dj1", password: PASSWORD }));
    expect(dj).not.toBe("");
    const id = await t.track(1);
    await t.db.execute("UPDATE tracks SET blocked = 1 WHERE id = ?", [id]);
    expect((await t.call("POST", "/api/admin/library/restore", undefined, { id })).status).toBe(401);
    expect((await t.call("POST", "/api/admin/library/restore", dj, { id })).status).toBe(403);
    expect(await blocked(t, id)).toBe(1);
  });
});

describe("cue point rules", () => {
  it("accepts any set cues in order inside the track, and ignores unset ones", () => {
    expect(cuesAreValid(NO_CUES, 1_000)).toBe(true);
    expect(cuesAreValid({ startMs: 0, introMs: null, outroMs: 500, endMs: 1_000 }, 1_000)).toBe(true);
    expect(cuesAreValid({ startMs: 600, introMs: null, outroMs: 500, endMs: null }, 1_000)).toBe(false);
    expect(cuesAreValid({ startMs: 1.5, introMs: null, outroMs: null, endMs: null }, 1_000)).toBe(false);
    expect(cuesAreValid({ startMs: null, introMs: null, outroMs: null, endMs: 1_001 }, 1_000)).toBe(false);
  });
});
