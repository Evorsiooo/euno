import { describe, expect, it } from "vitest";
import { SERVER_MODULES } from "../../modules/server";
import { applyMigrations } from "../../platform/db/migrator";
import { moduleMigrations } from "../../worker/modules";
import { adminCookie, build, hashOf, meta, MP3, send, start, type Finished, type Started } from "../worker/support/uploadRig";

async function rig() {
  const t = build();
  await applyMigrations(t.db, moduleMigrations(SERVER_MODULES));
  const cookie = await adminCookie(t);
  await t.services.settings.save("modules", { enabled: ["importers"] });
  const made = await t.call("POST", "/api/modules/importers/keys", cookie, { name: "Laptop" });
  const { key } = await made.json<{ key: string }>();
  const api = (method: string, path: string, body?: unknown, secret = key) =>
    t.app.request(`https://euno.test/api/modules/importers${path}`, {
      method,
      headers: { "content-type": "application/json", authorization: `Bearer ${secret}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { ...t, cookie, key, api };
}

describe("upload service", () => {
  it("adds a track and a playlist with a key, and keeps only the key's hash", async () => {
    const t = await rig();
    expect(t.key).toMatch(/^key_[0-9a-f]{64}$/);
    const stored = await t.db.query<{ key_hash: string }>("SELECT key_hash FROM importers_keys");
    expect(stored.rows[0]?.key_hash).not.toContain(t.key);

    const file = { hash: hashOf(1), bytes: MP3.length, kind: "mp3" };
    const [started] = (await (await t.api("POST", "/v1/upload/start", { files: [file] })).json<{ files: Started }>()).files;
    expect(started?.status).toBe("upload");
    await send(t, started!, MP3);
    const [done] = (await (await t.api("POST", "/v1/upload/finish", { items: [meta(started!.uploadId!)] })).json<{ items: Finished }>()).items;
    expect(done?.status).toBe("added");

    // Sent again, the same audio is not uploaded twice and names its track.
    const again = (await (await t.api("POST", "/v1/upload/start", { files: [file] })).json<{ files: unknown[] }>()).files;
    expect(again).toEqual([{ hash: hashOf(1), status: "exists", trackId: done?.trackId }]);
    // The screen's own route says the same.
    expect(await start(t, t.cookie, [file])).toEqual(again);

    const playlist = await (await t.api("POST", "/v1/playlists", { name: "Old station", mode: "general", interval: null, weight: 1, jingleMode: false, enabled: true })).json<{ id: string }>();
    expect(await (await t.api("POST", "/v1/playlists/tracks", { id: playlist.id, trackIds: [done!.trackId] })).json()).toEqual({ ok: true, added: 1 });
    expect(await (await t.api("GET", "/v1/playlists")).json()).toMatchObject({ playlists: [{ id: playlist.id, name: "Old station" }] });
    expect(await (await t.api("GET", "/v1/limits")).json()).toMatchObject({ ok: true, maxFilesPerRequest: 5 });

    const log = await t.db.query<{ action: string; target: string | null }>("SELECT action, target FROM audit_log WHERE action LIKE 'ingest.%' AND action <> 'ingest.key_create' ORDER BY action");
    expect(log.rows).toEqual(["ingest.playlist_save", "ingest.playlist_tracks", "ingest.upload_finish"].map((action) => ({ action, target: "Laptop" })));
  });

  it("refuses a wrong, removed or demoted key, and answers nothing while off", async () => {
    const t = await rig();
    const limits = (secret = t.key) => t.api("GET", "/v1/limits", undefined, secret);
    expect((await limits(`key_${"0".repeat(64)}`)).status).toBe(403);
    expect((await limits("")).status).toBe(403);

    await t.db.execute("UPDATE users SET role = 'dj' WHERE username = 'admin'");
    expect((await limits()).status).toBe(403);
    await t.db.execute("UPDATE users SET role = 'admin' WHERE username = 'admin'");
    expect((await limits()).status).toBe(200);

    const list = await (await t.call("GET", "/api/modules/importers/keys", t.cookie)).json<{ keys: { id: string; lastUsedAtUtcMs: number | null }[] }>();
    expect(list.keys[0]?.lastUsedAtUtcMs).not.toBeNull();
    await t.call("POST", "/api/modules/importers/keys/delete", t.cookie, { id: list.keys[0]!.id });
    expect((await limits()).status).toBe(403);

    await t.services.settings.save("modules", { enabled: [] });
    expect((await limits()).status).toBe(404);
  });

  it("stops at the most keys the admin allows", async () => {
    const t = await rig();
    for (let n = 0; n < 4; n += 1) expect((await t.call("POST", "/api/modules/importers/keys", t.cookie, { name: `k${n}` })).status).toBe(200);
    expect((await t.call("POST", "/api/modules/importers/keys", t.cookie, { name: "one too many" })).status).toBe(409);
  });
});
