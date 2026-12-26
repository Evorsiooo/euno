import { describe, expect, it } from "vitest";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { adminCookie, build, cookieOf, finish, hashOf, meta, MP3, PASSWORD, send, SESSION, SETUP, start, type Built } from "./support/uploadRig";

/** A backup storage kept in memory, answering the signed requests the app makes. */
function fakeS3() {
  const objects = new Map<string, Uint8Array>();
  let down = false;
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    if (down) return new Response(null, { status: 500 });
    const key = decodeURIComponent(new URL(url).pathname.slice("/backups/".length));
    if (init.method === "PUT") {
      objects.set(key, new Uint8Array(init.body as Uint8Array));
      return new Response(null);
    }
    if (init.method === "DELETE") {
      objects.delete(key);
      return new Response(null, { status: 204 });
    }
    const found = objects.get(key);
    if (found === undefined) return new Response(null, { status: 404 });
    return new Response(init.method === "HEAD" ? null : (found as Uint8Array<ArrayBuffer>), { headers: { "content-length": String(found.length) } });
  };
  return { objects, fetch, break: (value: boolean) => void (down = value) };
}

const TARGET = { endpointUrl: "https://s3.example.com", region: "auto", bucket: "backups", accessKeyId: "key", secretAccessKey: "very-secret" };

function rig() {
  const t = build();
  const s3 = fakeS3();
  Object.assign(t.services, {
    publicFetch: s3.fetch,
    storageFetch: async (url: string, init: RequestInit) => {
      await t.storage.putFromPresignedUrl(url, init.body as Uint8Array, new Headers(init.headers).get("content-type") ?? "");
      return new Response(null);
    },
  });
  const app = createApp(t.services, parseAppConfig({ SESSION_SECRET: SESSION, SETUP_CODE: SETUP }));
  const call: Built["call"] = (method, path, cookie, body) =>
    app.request(`https://euno.test${path}`, { method, headers: { "content-type": "application/json", ...(cookie === undefined ? {} : { cookie }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { ...t, call, s3 };
}
type Rig = ReturnType<typeof rig>;

async function upload(t: Rig, admin: string, n: number, title: string) {
  const [file] = await start(t, admin, [{ hash: hashOf(n), bytes: MP3.length, kind: "mp3" }]);
  await send(t, file!, MP3);
  const [done] = await finish(t, admin, [meta(file!.uploadId!, { title })]);
  return done!.trackId!;
}

interface View {
  storage: { bucket: string; usable: boolean } | null;
  progress: { kind: string; phase: string; missing?: number; names?: string[] } | null;
  error: string | null;
  backups: { id: string; preset: string; files: number; beforeRestore: boolean }[] | null;
}
const view = async (t: Rig, admin: string) => (await t.call("GET", "/api/admin/backups", admin)).json<View>();

/** Steps until nothing is under way, as the Backups page does. */
async function run(t: Rig, admin: string): Promise<View> {
  for (let i = 0; i < 200; i += 1) {
    await t.call("POST", "/api/admin/backups/step", admin, {});
    const now = await view(t, admin);
    if (now.progress === null || now.progress.phase === "done") return now;
  }
  throw new Error("never finished");
}

async function connected() {
  const t = rig();
  const admin = await adminCookie(t);
  // No backups of their own: each test asks for the ones it needs.
  await t.services.settings.save("backups", { ...(await t.services.settings.get("backups")), everyHours: 0 });
  expect((await t.call("POST", "/api/admin/backups/storage", admin, TARGET)).status).toBe(200);
  const id = await upload(t, admin, 1, "Kept song");
  return { t, admin, id };
}

async function backUp(t: Rig, admin: string, preset: "full" | "light") {
  expect((await t.call("POST", "/api/admin/backups/start", admin, { preset })).status).toBe(200);
  return run(t, admin);
}

const songKey = async (t: Rig) => String((await t.db.query<{ object_key: string }>("SELECT object_key FROM stored_objects")).rows[0]?.object_key);
const titles = async (t: Rig) => (await t.db.query<{ title: string }>("SELECT title FROM tracks ORDER BY title")).rows.map((row) => row.title);
const pooled = (t: Rig) => [...t.s3.objects.keys()].filter((key) => key.startsWith("files/"));

describe("backups", () => {
  it("copies songs in a full backup, leaves them in a light one, and never writes a key or secret", async () => {
    const { t, admin } = await connected();
    const light = await backUp(t, admin, "light");
    expect(light.backups).toMatchObject([{ preset: "light", files: 0 }]);
    expect(pooled(t)).toEqual([]);
    await backUp(t, admin, "full");
    expect(pooled(t)).toEqual([`files/${await songKey(t)}`]);
    const written = [...t.s3.objects.values()].map((bytes) => new TextDecoder().decode(bytes)).join("\n");
    expect(written).toContain("Kept song");
    expect(written).not.toContain("very-secret");
    expect(written).not.toContain("secret.session");
    expect(JSON.stringify(await view(t, admin))).not.toContain("very-secret");
  });

  it("puts the database back, backing up what is there first", async () => {
    const { t, admin, id } = await connected();
    const first = (await backUp(t, admin, "light")).backups![0]!.id;
    await t.db.execute("UPDATE tracks SET title = 'Changed' WHERE id = ?", [id]);
    await upload(t, admin, 2, "Added later");
    expect((await t.call("POST", "/api/admin/backups/restore", admin, { id: first })).status).toBe(200);
    const after = await run(t, admin);
    expect(after.progress).toMatchObject({ kind: "restore", phase: "done", missing: 0 });
    expect(after.backups!.map((backup) => backup.beforeRestore)).toEqual([true, false]);
    expect(await titles(t)).toEqual(["Kept song"]);
    // Whoever restored is still signed in.
    expect((await t.call("GET", "/api/admin/backups", admin)).status).toBe(200);
  });

  it("restores onto a new install whose admin has the same name", async () => {
    const old = await connected();
    const first = (await backUp(old.t, old.admin, "full")).backups![0]!.id;
    await old.t.call("POST", "/api/admin/users/reset-code", old.admin, { username: "admin" });
    const t = rig();
    for (const [key, value] of old.t.s3.objects) t.s3.objects.set(key, value);
    const admin = await adminCookie(t);
    await t.services.settings.save("backups", { ...(await t.services.settings.get("backups")), everyHours: 0 });
    await t.call("POST", "/api/admin/backups/storage", admin, TARGET);
    await t.call("POST", "/api/admin/backups/restore", admin, { id: first });
    expect((await run(t, admin)).progress).toMatchObject({ kind: "restore", phase: "done", missing: 0 });
    expect(await titles(t)).toEqual(["Kept song"]);
    expect((await t.db.query("SELECT username FROM users")).rows).toEqual([{ username: "admin" }]);
  });

  it("brings a lost file back from a full backup", async () => {
    const { t, admin } = await connected();
    const full = (await backUp(t, admin, "full")).backups![0]!.id;
    const key = await songKey(t);
    await t.storage.delete("main", key);
    await t.call("POST", "/api/admin/backups/restore", admin, { id: full });
    expect((await run(t, admin)).progress).toMatchObject({ missing: 0 });
    expect(await t.storage.head("main", key)).toMatchObject({ bytes: MP3.length });
  });

  it("names the songs a light restore cannot find", async () => {
    const { t, admin } = await connected();
    const light = (await backUp(t, admin, "light")).backups![0]!.id;
    await t.storage.delete("main", await songKey(t));
    await t.call("POST", "/api/admin/backups/restore", admin, { id: light });
    expect((await run(t, admin)).progress).toMatchObject({ missing: 1, names: ["Artist - Kept song"] });
  });

  it("keeps only the number of backups set, and deletes files no kept backup uses", async () => {
    const { t, admin, id } = await connected();
    await t.services.settings.save("backups", { ...(await t.services.settings.get("backups")), keep: 1 });
    await backUp(t, admin, "full");
    await t.call("POST", "/api/admin/library/delete", admin, { ids: [id] });
    await t.call("POST", "/api/admin/trash/empty", admin, { before: Date.now() + 1_000 });
    const after = await backUp(t, admin, "full");
    expect(after.backups).toHaveLength(1);
    expect(pooled(t)).toEqual([]);
    expect([...t.s3.objects.keys()].filter((key) => key.endsWith("manifest.json"))).toHaveLength(1);
  });

  it("gets through a library larger than one step, a little at a time", async () => {
    const { t, admin } = await connected();
    await upload(t, admin, 2, "Second");
    await t.services.settings.save("backups", { ...(await t.services.settings.get("backups")), requestsPerStep: 6, rowsPerPiece: 10 });
    const done = await backUp(t, admin, "full");
    expect(done.backups).toMatchObject([{ files: 2 }]);
    expect(pooled(t)).toHaveLength(2);
    expect((await backUp(t, admin, "full")).backups).toHaveLength(2);
  });

  it("makes a backup on its own when one is due, one visit after another", async () => {
    const { t, admin } = await connected();
    await t.services.settings.save("backups", { ...(await t.services.settings.get("backups")), visitSeconds: 1, everyHours: 1, requestsPerStep: 500 });
    // The visit after any admin request starts it.
    for (let i = 0; i < 20 && (await view(t, admin)).backups!.length === 0; i += 1) await new Promise((done) => setTimeout(done, 100));
    expect((await view(t, admin)).backups).toHaveLength(1);
  });

  it("gives up after several failures and says so", async () => {
    const { t, admin } = await connected();
    await t.services.settings.save("backups", { ...(await t.services.settings.get("backups")), attempts: 2 });
    await t.call("POST", "/api/admin/backups/start", admin, {});
    t.s3.break(true);
    await t.call("POST", "/api/admin/backups/step", admin, {});
    await t.call("POST", "/api/admin/backups/step", admin, {});
    t.s3.break(false);
    expect(await view(t, admin)).toMatchObject({ progress: null, error: "The last backup failed. Check the backup storage." });
  });

  it("refuses a storage that does not answer, and a private or plain address", async () => {
    const t = rig();
    const admin = await adminCookie(t);
    t.s3.break(true);
    expect((await t.call("POST", "/api/admin/backups/storage", admin, TARGET)).status).toBe(502);
    t.s3.break(false);
    for (const endpointUrl of ["http://s3.example.com", "https://127.0.0.1"]) {
      expect((await t.call("POST", "/api/admin/backups/storage", admin, { ...TARGET, endpointUrl })).status).toBe(400);
    }
    expect((await view(t, admin)).storage).toBeNull();
  });

  it("is closed to DJs and visitors", async () => {
    const t = rig();
    const admin = await adminCookie(t);
    await t.call("POST", "/api/admin/users", admin, { username: "djone", password: PASSWORD, role: "dj" });
    const dj = cookieOf(await t.call("POST", "/api/auth/sign-in", undefined, { username: "djone", password: PASSWORD }));
    for (const [method, path, body] of [
      ["GET", "/api/admin/backups", undefined],
      ["POST", "/api/admin/backups/storage", TARGET],
      ["POST", "/api/admin/backups/disconnect", {}],
      ["POST", "/api/admin/backups/start", {}],
      ["POST", "/api/admin/backups/step", {}],
      ["POST", "/api/admin/backups/restore", { id: "a" }],
      ["POST", "/api/admin/backups/cancel", {}],
    ] as const) {
      expect((await t.call(method, path, undefined, body)).status).toBe(401);
      expect((await t.call(method, path, dj, body)).status).toBe(403);
    }
  });
});
