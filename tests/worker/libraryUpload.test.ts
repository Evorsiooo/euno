import { describe, expect, it } from "vitest";
import { audioObjectKey } from "../../core";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { SETTINGS_GROUPS } from "../../platform/settings";
import { makeServices } from "./support/services";
import { MP3, M4A, NO_CUES, PASSWORD, SESSION, SETUP, adminCookie, build, cookieOf, count, finish, hashOf, meta, send, start } from "./support/uploadRig";
import { SqlUploadStore, SqlTrashStore } from "../../platform/adapters/library";

describe("Library upload", () => {
  it("takes a file from start to a track: link, bytes, check, track", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const [file] = await start(t, admin, [{ hash: hashOf(1), bytes: MP3.length, kind: "mp3" }]);
    expect(file).toEqual(expect.objectContaining({ status: "upload", contentType: "audio/mpeg" }));
    expect(await count(t, "pending_uploads")).toBe(1);
    await send(t, file!, MP3);
    const [done] = await finish(t, admin, [meta(file!.uploadId!)]);
    expect(done).toEqual(expect.objectContaining({ status: "added" }));
    expect(await count(t, "pending_uploads")).toBe(0);
    expect(await count(t, "stored_objects")).toBe(1);
    const list = await (await t.call("GET", "/api/admin/library", admin)).json<{ tracks: { id: string; title: string; durationMs: number }[] }>();
    expect(list.tracks).toEqual([
      expect.objectContaining({
        id: done!.trackId,
        title: "Song",
        durationMs: 180_000,
      }),
    ]);
    const stored = await t.db.query<{
      object_key: string;
      bytes: number;
      content_type: string;
    }>("SELECT object_key, bytes, content_type FROM stored_objects");
    expect(stored.rows[0]).toEqual({
      object_key: audioObjectKey(hashOf(1), "mp3"),
      bytes: MP3.length,
      content_type: "audio/mpeg",
    });
  });

  it("accepts an m4a, and skips a file whose audio is already stored, or listed twice", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const [m4a] = await start(t, admin, [{ hash: hashOf(2), bytes: M4A.length, kind: "m4a" }]);
    await send(t, m4a!, M4A);
    expect((await finish(t, admin, [meta(m4a!.uploadId!)]))[0]?.status).toBe("added");
    const again = await start(t, admin, [
      { hash: hashOf(2), bytes: M4A.length, kind: "m4a" },
      { hash: hashOf(3), bytes: 10, kind: "mp3" },
      { hash: hashOf(3), bytes: 10, kind: "mp3" },
    ]);
    expect(again.map((f) => [f.status, f.reason])).toEqual([
      ["exists", undefined],
      ["upload", undefined],
      ["refused", "duplicate"],
    ]);
  });

  it("refuses a file over the size setting, or when storage is full, and writes nothing for it", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.call("PUT", "/api/admin/settings/library", admin, {
      ...SETTINGS_GROUPS.library.defaults,
      maxUploadBytes: 1_000,
      maxFilesPerRequest: 2,
    });
    const [big] = await start(t, admin, [{ hash: hashOf(4), bytes: 1_001, kind: "mp3" }]);
    expect(big).toEqual(expect.objectContaining({ status: "refused", reason: "too_big" }));
    await t.call("PUT", "/api/admin/settings/library", admin, {
      ...SETTINGS_GROUPS.library.defaults,
      maxUploadBytes: 5_000_000,
      maxFilesPerRequest: 2,
    });
    const [full] = await start(t, admin, [{ hash: hashOf(5), bytes: 2_000_000, kind: "mp3" }]);
    expect(full).toEqual(expect.objectContaining({ status: "refused", reason: "storage_full" }));
    expect(await count(t, "pending_uploads")).toBe(0);
    const three = [6, 7, 8].map((n) => ({
      hash: hashOf(n),
      bytes: 10,
      kind: "mp3",
    }));
    expect(
      (
        await t.call("POST", "/api/admin/library/upload/start", admin, {
          files: three,
        })
      ).status,
    ).toBe(400);
  });

  it("lets uploads through while a usage limit is not reached, and asks only for files that need a link", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.services.usage.admin.settingsStore.saveChange({
      settings: { limitsEnabled: true, protectionEnabled: true, cacheSeconds: 1, flushIntervalSeconds: 60 },
      upsertLimits: [{ scope: "site", provider: "cloudflare-d1", metric: "db.rows_written", softLimit: null, hardLimit: 5, enabled: true }],
    });
    t.services.usage.evaluator.invalidate();
    const one = await start(t, admin, [{ hash: hashOf(20), bytes: 10, kind: "mp3" }]);
    expect(one[0]?.status).toBe("upload");
    // Two new files cost more than the limit leaves; one that is too big costs nothing and does not tip it.
    const two = await start(t, admin, [
      { hash: hashOf(21), bytes: 10, kind: "mp3" },
      { hash: hashOf(22), bytes: 10, kind: "mp3" },
    ]);
    expect(two.map((f) => f.reason)).toEqual(["busy", "busy"]);
    const mixed = await start(t, admin, [
      { hash: hashOf(23), bytes: 10, kind: "mp3" },
      { hash: hashOf(24), bytes: 999_999_999_999, kind: "mp3" },
    ]);
    expect(mixed.map((f) => f.status)).toEqual(["upload", "refused"]);
  });

  it("refuses every file while a usage limit is reached", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.services.usage.admin.settingsStore.saveChange({
      settings: {
        limitsEnabled: true,
        protectionEnabled: true,
        cacheSeconds: 1,
        flushIntervalSeconds: 60,
      },
      upsertLimits: [
        {
          scope: "site",
          provider: "cloudflare-d1",
          metric: "db.rows_written",
          softLimit: null,
          hardLimit: 2,
          enabled: true,
        },
      ],
    });
    t.services.usage.evaluator.invalidate?.();
    const files = await start(t, admin, [{ hash: hashOf(9), bytes: 10, kind: "mp3" }]);
    expect(files[0]).toEqual(expect.objectContaining({ status: "refused", reason: "busy" }));
  });

  it("stores the same audio once when two reservations for it finish", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const [a] = await start(t, admin, [{ hash: hashOf(15), bytes: MP3.length, kind: "mp3" }]);
    const [b] = await start(t, admin, [{ hash: hashOf(15), bytes: MP3.length, kind: "mp3" }]);
    await send(t, a!, MP3);
    const done = await finish(t, admin, [meta(a!.uploadId!), meta(b!.uploadId!, { title: "Second" })]);
    expect(done.map((d) => d.status)).toEqual(["added", "added"]);
    expect(await count(t, "stored_objects")).toBe(1);
    expect(await count(t, "tracks")).toBe(2);
    expect(await count(t, "pending_uploads")).toBe(0);
  });

  it("is for admins only and says nothing about internals when storage is missing", async () => {
    const t = build();
    const admin = await adminCookie(t);
    expect(
      (
        await t.call("POST", "/api/admin/library/upload/start", undefined, {
          files: [{ hash: hashOf(1), bytes: 1, kind: "mp3" }],
        })
      ).status,
    ).toBe(401);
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
    expect(
      (
        await t.call("POST", "/api/admin/library/upload/start", dj, {
          files: [{ hash: hashOf(1), bytes: 1, kind: "mp3" }],
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await t.call("POST", "/api/admin/library/upload/start", admin, {
          files: [{ hash: "xyz", bytes: 1, kind: "mp3" }],
        })
      ).status,
    ).toBe(400);
    const bare = makeServices();
    const app = createApp(bare, parseAppConfig({ SESSION_SECRET: SESSION, SETUP_CODE: SETUP }));
    const setup = await app.request("https://euno.test/api/auth/setup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        setupCode: SETUP,
        username: "admin",
        password: PASSWORD,
      }),
    });
    const res = await app.request("https://euno.test/api/admin/library/upload/start", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: cookieOf(setup),
      },
      body: JSON.stringify({
        files: [{ hash: hashOf(1), bytes: 1, kind: "mp3" }],
      }),
    });
    expect(res.status).toBe(503);
    expect(await res.text()).not.toMatch(/storage/i);
  });
});

describe("delete and finish", () => {
  it("does not add a track to audio that was deleted in between, and keeps the file retryable", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const bytes = MP3.length;
    const [first] = await start(t, admin, [{ hash: hashOf(1), bytes, kind: "mp3" }]);
    const [second] = await start(t, admin, [{ hash: hashOf(1), bytes, kind: "mp3" }]);
    await send(t, first!, MP3);
    const [done] = await finish(t, admin, [meta(first!.uploadId!)]);
    expect(done?.status).toBe("added");
    const known = (await t.db.query<{ id: string }>("SELECT id FROM stored_objects")).rows[0]!.id;
    const trash = new SqlTrashStore(t.db);
    await trash.add([done!.trackId!], Date.now());
    await trash.purge([done!.trackId!], Date.now(), Date.now());
    const uploads = new SqlUploadStore(t.db);
    const added = await uploads.commit({
      pendingId: second!.uploadId!,
      object: null,
      track: { id: "t", storedObjectId: known, title: "x", artist: "", album: "", durationMs: 1, bpm: null, energy: null, camelotKey: null, beatOffsetMs: null, integratedLufs: null, cues: NO_CUES, isJingle: false, allowLoopMix: false, createdAtUtcMs: 1 },
    });
    expect(added).toBe(false);
    expect((await t.db.query("SELECT id FROM tracks")).rows).toEqual([]);
    expect(await uploads.getPending(second!.uploadId!)).not.toBeNull();
  });
});
