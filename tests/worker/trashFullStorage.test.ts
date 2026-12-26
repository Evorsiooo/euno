import { describe, expect, it } from "vitest";
import { createTargetUsedBytes } from "../../platform/adapters/storage";
import { SETTINGS_GROUPS } from "../../platform/settings";
import { adminCookie, build, finish, hashOf, meta, MP3, send, start } from "./support/uploadRig";

const rows = async (t: ReturnType<typeof build>, sql: string) => (await t.db.query(sql)).rows;

async function upload(t: ReturnType<typeof build>, admin: string, n: number) {
  const [file] = await start(t, admin, [{ hash: hashOf(n), bytes: MP3.length, kind: "mp3" }]);
  await send(t, file!, MP3);
  const [done] = await finish(t, admin, [meta(file!.uploadId!)]);
  return done!.trackId!;
}

describe("song trash and uploads", () => {
  it("brings a trashed song back when the same file is uploaded again", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const id = await upload(t, admin, 1);
    await t.call("POST", "/api/admin/library/delete", admin, { ids: [id] });
    const [again] = await start(t, admin, [{ hash: hashOf(1), bytes: MP3.length, kind: "mp3" }]);
    expect(again).toMatchObject({ status: "exists", trackId: id });
    expect(await rows(t, "SELECT id FROM tracks")).toEqual([{ id }]);
    expect(await rows(t, "SELECT id FROM track_trash")).toEqual([]);
  });

  /** The test storage holds 1,000,000 bytes; this leaves no room for one more byte once both songs are counted. */
  async function fill(t: ReturnType<typeof build>, admin: string) {
    // Room is judged from the database, as the real adapters do; the local one only counts the bytes it was sent.
    const used = createTargetUsedBytes(t.db);
    const select = t.storage.selectWritableTarget.bind(t.storage);
    t.storage.selectWritableTarget = async (bytes: number) => select(bytes + (await used("main")));
    const first = await upload(t, admin, 1);
    const second = await upload(t, admin, 2);
    await t.db.execute("UPDATE stored_objects SET bytes = 500000");
    await t.call("POST", "/api/admin/library/delete", admin, { ids: [first] });
    await t.call("POST", "/api/admin/library/delete", admin, { ids: [second] });
    await t.db.execute("UPDATE track_trash SET deleted_at_utc_ms = 1 WHERE id = ?", [first]);
    return { first, second };
  }

  it("deletes the longest-trashed song, and only as many as needed, when storage is full", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const { second } = await fill(t, admin);
    const [file] = await start(t, admin, [{ hash: hashOf(3), bytes: MP3.length, kind: "mp3" }]);
    expect(file?.status).toBe("upload");
    expect(await rows(t, "SELECT id FROM track_trash")).toEqual([{ id: second }]);
  });

  it("does not delete a song to make room for upload reservations", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await fill(t, admin);
    await t.db.execute("UPDATE stored_objects SET bytes = 400000");
    await t.db.execute("INSERT INTO pending_uploads (id, target_id, object_key, expected_bytes, content_type, created_by_user_id, expires_at_utc_ms, created_at_utc_ms) VALUES ('x', 'main', 'audio/x', 900000, 'audio/mpeg', 'u', 9999999999999, 1)");
    const [file] = await start(t, admin, [{ hash: hashOf(3), bytes: MP3.length, kind: "mp3" }]);
    expect(file?.status).toBe("refused");
    expect(await rows(t, "SELECT id FROM track_trash")).toHaveLength(2);
  });

  it("deletes nothing when another upload's reservation would still leave no room", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await fill(t, admin);
    await t.db.execute("INSERT INTO pending_uploads (id, target_id, object_key, expected_bytes, content_type, created_by_user_id, expires_at_utc_ms, created_at_utc_ms) VALUES ('x', 'main', 'audio/x', 900000, 'audio/mpeg', 'u', 9999999999999, 1)");
    const [file] = await start(t, admin, [{ hash: hashOf(3), bytes: MP3.length, kind: "mp3" }]);
    expect(file?.status).toBe("refused");
    expect(await rows(t, "SELECT id FROM track_trash")).toHaveLength(2);
  });

  it("deletes nothing when that is switched off, or when it would not make enough room", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await fill(t, admin);
    const [big] = await start(t, admin, [{ hash: hashOf(3), bytes: 2_000_000, kind: "mp3" }]);
    expect(big).toMatchObject({ status: "refused", reason: "storage_full" });
    await t.call("PUT", "/api/admin/settings/trash", admin, { ...SETTINGS_GROUPS.trash.defaults, freeSpaceWhenFull: false });
    const [off] = await start(t, admin, [{ hash: hashOf(4), bytes: MP3.length, kind: "mp3" }]);
    expect(off).toMatchObject({ status: "refused", reason: "storage_full" });
    expect(await rows(t, "SELECT id FROM track_trash")).toHaveLength(2);
  });
});
