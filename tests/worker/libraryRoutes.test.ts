import { describe, expect, it } from "vitest";
import { SETTINGS_GROUPS } from "../../platform/settings";
import { SqlLibraryStore } from "../../platform/adapters/library";
import type { NewTrack, ObjectStorage } from "../../platform/contracts";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { cuesAreValid } from "../../worker/library";
import { makeServices } from "./support/services";

const SESSION = "euno-session-secret-0123456789abcdef";
const SETUP = "my setup code";
const PASSWORD = "a long enough password";
const NO_CUES = { startMs: null, introMs: null, outroMs: null, endMs: null };

function build(withStorage = true) {
  const deleted: string[] = [];
  let failDelete = false;
  const storage = {
    delete: async (target: string, key: string) => {
      if (failDelete) throw new Error("bucket down");
      deleted.push(`${target}/${key}`);
    },
  } as unknown as ObjectStorage;
  const services = makeServices({ storage: withStorage ? storage : null });
  const db = services.usage.database;
  const store = new SqlLibraryStore(db);
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: SESSION, SETUP_CODE: SETUP }));
  const call = (method: string, path: string, cookie: string | undefined, body?: unknown) =>
    app.request(`https://euno.test${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(cookie === undefined ? {} : { cookie }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const object = async (id: string) =>
    db.execute(
      "INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES (?, 'main', ?, ?, 10, 'audio/mpeg', 1, 1)",
      [id, `audio/${id}`, `hash-${id}`],
    );
  const track = async (n: number, extra: Partial<NewTrack> = {}) => {
    const id = `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
    const objectId = extra.storedObjectId ?? `obj-${n}`;
    if (extra.storedObjectId === undefined) await object(objectId);
    await store.add({
      id,
      storedObjectId: objectId,
      title: `Song ${n}`,
      artist: "Artist A",
      album: "Album A",
      durationMs: 200_000,
      bpm: null,
      energy: null,
      camelotKey: null,
      integratedLufs: null,
      cues: NO_CUES,
      isJingle: false,
      allowLoopMix: false,
      createdAtUtcMs: 1_000 + n,
      ...extra,
    });
    return id;
  };
  return {
    services,
    call,
    store,
    track,
    deleted,
    db,
    failDeletes: () => (failDelete = true),
  };
}
type Built = ReturnType<typeof build>;
const cookieOf = (res: Response): string => (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
const adminCookie = async (t: Built) =>
  cookieOf(
    await t.call("POST", "/api/auth/setup", undefined, {
      setupCode: SETUP,
      username: "admin",
      password: PASSWORD,
    }),
  );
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

  it("deletes the track and leaves the audio when no storage is set up", async () => {
    const t = build(false);
    const admin = await adminCookie(t);
    const id = await t.track(1);
    expect((await t.call("POST", "/api/admin/library/delete", admin, { ids: [id] })).status).toBe(200);
    expect((await list(t, admin)).tracks).toEqual([]);
    expect(t.deleted).toEqual([]);
    expect((await t.db.query("SELECT id FROM stored_objects")).rows).toHaveLength(1);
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

  it("removes the audio only when the last track that uses it is deleted", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const a = await t.track(1);
    const b = await t.track(2, { storedObjectId: "obj-1" });
    const c = await t.track(3);
    expect((await t.call("POST", "/api/admin/library/delete", admin, { ids: [a] })).status).toBe(200);
    expect(t.deleted).toEqual([]);
    expect(
      (
        await t.call("POST", "/api/admin/library/delete", admin, {
          ids: [b, c],
        })
      ).status,
    ).toBe(200);
    expect(t.deleted.sort()).toEqual(["main/audio/obj-1", "main/audio/obj-3"]);
    expect((await t.db.query("SELECT id FROM stored_objects")).rows).toEqual([]);
    expect((await list(t, admin)).tracks).toEqual([]);
    const audit = await (await t.call("GET", "/api/admin/audit", admin)).json<{ entries: { action: string; target: string }[] }>();
    expect(audit.entries.map((e) => [e.action, e.target])).toEqual([
      ["library.track_delete", "2"],
      ["library.track_delete", "1"],
    ]);
  });

  it("keeps the stored-object row when the bucket cannot delete, and ignores unknown or repeated ids", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const a = await t.track(1);
    t.failDeletes();
    const res = await t.call("POST", "/api/admin/library/delete", admin, {
      ids: [a, a, "11111111-1111-1111-1111-111111111111"],
    });
    expect(res.status).toBe(200);
    expect((await list(t, admin)).tracks).toEqual([]);
    expect((await t.db.query("SELECT id FROM stored_objects")).rows).toHaveLength(1);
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

describe("cue point rules", () => {
  it("accepts any set cues in order inside the track, and ignores unset ones", () => {
    expect(cuesAreValid(NO_CUES, 1_000)).toBe(true);
    expect(cuesAreValid({ startMs: 0, introMs: null, outroMs: 500, endMs: 1_000 }, 1_000)).toBe(true);
    expect(cuesAreValid({ startMs: 600, introMs: null, outroMs: 500, endMs: null }, 1_000)).toBe(false);
    expect(cuesAreValid({ startMs: 1.5, introMs: null, outroMs: null, endMs: null }, 1_000)).toBe(false);
    expect(cuesAreValid({ startMs: null, introMs: null, outroMs: null, endMs: 1_001 }, 1_000)).toBe(false);
  });
});
