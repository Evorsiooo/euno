import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ConfigError } from "../../worker/config";
import { buildNodeRuntime, type NodeRuntime } from "../../hosts/node/runtime";
import { createBotGuard, createObjectStorage } from "../../worker/services";

const dirs: string[] = [];
const runtimes: NodeRuntime[] = [];

afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.close();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A fresh, empty libSQL file: the host creates the schema itself at start. */
function freshDatabaseUrl(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "euno-node-"));
  dirs.push(dir);
  return `file:${path.join(dir, "euno.db")}`;
}

const S3_SETTINGS = {
  S3_ENDPOINT_URL: "https://s3.example.test",
  S3_REGION: "auto",
  S3_BUCKET: "media",
  S3_ACCESS_KEY_ID: "key",
  S3_SECRET_ACCESS_KEY: "secret",
  S3_PUBLIC_BASE_URL: "https://cdn.example.test",
};

const S3_TARGET = {
  config: { targetId: "primary", provider: "s3" as const, publicBaseUrl: S3_SETTINGS.S3_PUBLIC_BASE_URL, softCapBytes: 1_000, priority: 0, enabled: true },
  s3: { endpointUrl: S3_SETTINGS.S3_ENDPOINT_URL, region: "auto", bucketName: "media", accessKeyId: "key", secretAccessKey: "secret" },
};

async function start(extra: Record<string, string> = {}, fetchFn?: typeof fetch): Promise<NodeRuntime> {
  const runtime = await buildNodeRuntime(
    { DATABASE_URL: freshDatabaseUrl(), SESSION_SECRET: "euno-session-secret-0123456789abcdef", ...extra },
    { log: () => undefined, ...(fetchFn === undefined ? {} : { fetchFn }) },
  );
  runtimes.push(runtime);
  return runtime;
}

async function putOnDisk(runtime: NodeRuntime, key: string): Promise<void> {
  const link = await runtime.services.storage!.createPresignedPut({ targetId: "local", key, contentType: "audio/mpeg", maxBytes: 3, expiresInSeconds: 60, ifNoneMatchStar: true });
  await runtime.services.storageFetch!(link.uploadUrl, { method: "PUT", headers: { "content-type": "audio/mpeg", "if-none-match": "*" }, body: "abc" });
}

// Each start applies every migration to a real database file; on a slow CI disk that alone can pass 5 seconds.
describe("Node host runtime", { timeout: 30_000 }, () => {
  it("writes a setup code to the log while there is no admin and none is set, and that code works", async () => {
    const env = { DATABASE_URL: freshDatabaseUrl(), SESSION_SECRET: "euno-session-secret-0123456789abcdef" };
    const logged: string[] = [];
    const boot = async (extra: Record<string, string> = {}) => {
      logged.length = 0;
      const runtime = await buildNodeRuntime({ ...env, ...extra }, { log: (line) => logged.push(line) });
      runtimes.push(runtime);
      return runtime;
    };
    const code = () => /setup code for the first admin: (\S+)/.exec(logged.join("\n"))?.[1];
    const create = (runtime: NodeRuntime, setupCode: string) =>
      runtime.app.request("http://localhost/api/auth/setup", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost" },
        body: JSON.stringify({ setupCode, username: "owner", password: "a long private password" }),
      });

    await boot({ SETUP_CODE: "chosen-by-hand" });
    expect(code()).toBeUndefined();
    const first = await boot();
    expect(code()).toMatch(/^[A-Z0-9]{5}(-[A-Z0-9]{5}){3}$/);
    expect((await create(first, code()!)).status).toBe(200);
    await boot();
    expect(code()).toBeUndefined();
  });

  it("makes the folder of a database file, so a fresh install starts", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "euno-node-"));
    dirs.push(dir);
    for (const url of [`file:${path.join(dir, "a", "b", "euno.db")}`, `file://${path.join(dir, "c", "euno.db")}`]) {
      runtimes.push(await buildNodeRuntime({ DATABASE_URL: url, SESSION_SECRET: "euno-session-secret-0123456789abcdef" }, { log: () => undefined }));
    }
    expect([fs.existsSync(path.join(dir, "a", "b", "euno.db")), fs.existsSync(path.join(dir, "c", "euno.db"))]).toEqual([true, true]);
  });

  it("creates its own schema and secrets at start, then serves the shared app on the libSQL database", async () => {
    const runtime = await start({ SESSION_SECRET: "" });
    const tables = await runtime.services.usage.database.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'");
    expect(tables.rows.map((row) => row.name)).toEqual(expect.arrayContaining(["users", "schema_migrations", "channel_leases", "rate_limits"]));
    const res = await runtime.app.fetch(new Request("https://euno.test/api/health"));
    expect(res.status).toBe(200);
    // Settings and the coordinator share the one database (the coordinator needs the migrated tables).
    await runtime.services.usage.settings.save("server", { ...(await runtime.services.usage.settings.get("server")), storageRequestTimeoutMs: 1_234 });
    expect((await runtime.services.usage.settings.get("server")).storageRequestTimeoutMs).toBe(1_234);
    const lease = await runtime.services.coordinator.acquireLease({ channelId: "c", holderId: "dj", ttlSeconds: 30 });
    expect(lease.acquired).toBe(true);
  });

  it("does not count or show database rows when the database is a file on this machine", async () => {
    const runtime = await start();
    const { registry } = runtime.services.usage;
    expect(registry.get({ provider: "libsql", metric: "db.rows_read" })).toBeUndefined();
    expect(registry.get({ provider: "node", metric: "http.requests" })).toBeDefined();
    expect((await runtime.app.fetch(new Request("https://euno.test/api/health"))).status).toBe(200);
  });

  it("keeps files on its own disk, beside the database, when no S3 storage is set", async () => {
    const url = freshDatabaseUrl();
    const runtime = await start({ DATABASE_URL: url });
    expect((await runtime.services.storage?.listTargets())?.map((t) => [t.targetId, t.provider, t.enabled])).toEqual([["local", "local", true]]);
    expect(fs.existsSync(path.join(path.dirname(url.slice("file:".length)), "media", "objects"))).toBe(true);
    expect(runtime.media).not.toBeNull();
    expect(runtime.services.cleanup).not.toBeNull();
  });

  it("takes an upload through the storage contract, and follows the admin's storage and cache settings", async () => {
    const runtime = await start();
    const storage = runtime.services.storage;
    const media = runtime.media;
    if (!storage || media === null) throw new Error("storage expected");
    const link = await storage.createPresignedPut({ targetId: "local", key: "a/b.mp3", contentType: "audio/mpeg", maxBytes: 3, expiresInSeconds: 60, ifNoneMatchStar: true });
    expect(link.uploadUrl.startsWith("/media/a/b.mp3?")).toBe(true);
    // The Storage page's check sends to its own link without going over the network.
    expect((await runtime.services.storageFetch?.(link.uploadUrl, { method: "PUT", headers: { "content-type": "audio/mpeg", "if-none-match": "*" }, body: "abc" }))?.status).toBe(200);
    expect(await storage.head("local", "a/b.mp3")).toMatchObject({ targetId: "local", key: "a/b.mp3", bytes: 3, contentType: "audio/mpeg" });
    expect(new TextDecoder().decode(await storage.readRange("local", "a/b.mp3", { startByte: 1, endByte: 2 }))).toBe("bc");
    expect(storage.getPublicUrl("local", "a/b.mp3")).toBe("/media/a/b.mp3");
    const settings = runtime.services.usage.settings;
    await settings.save("server", { ...(await settings.get("server")), localMediaCacheSeconds: 7 });
    expect((await media(new Request("http://x/media/a/b.mp3"))).headers.get("cache-control")).toBe("public, max-age=7, immutable");
    await storage.delete("local", "a/b.mp3");
    expect(await storage.head("local", "a/b.mp3")).toBeNull();
    await settings.save("storage", { ...(await settings.get("storage")), primarySoftCapBytes: 2 });
    await expect(storage.selectWritableTarget(3)).rejects.toThrow();
    await settings.save("storage", { ...(await settings.get("storage")), primarySoftCapBytes: 100, primaryEnabled: false });
    await expect(storage.selectWritableTarget(3)).rejects.toThrow();
  });

  it("writes whole addresses when PUBLIC_URL is set, and takes its own links without the network", async () => {
    const runtime = await start({ PUBLIC_URL: "https://radio.example.test/" });
    const storage = runtime.services.storage;
    if (!storage) throw new Error("storage expected");
    expect(storage.getPublicUrl("local", "a b.mp3")).toBe("https://radio.example.test/media/a%20b.mp3");
    const link = await storage.createPresignedPut({ targetId: "local", key: "c", contentType: "text/plain", maxBytes: 2, expiresInSeconds: 60, ifNoneMatchStar: false });
    expect((await runtime.services.storageFetch?.(link.uploadUrl, { method: "PUT", headers: { "content-type": "text/plain" }, body: "ok" }))?.status).toBe(200);
    for (const bad of ["radio.example.test", "ftp://x", "https://x.test/radio", "https://x.test/?a=1"]) {
      await expect(buildNodeRuntime({ DATABASE_URL: freshDatabaseUrl(), PUBLIC_URL: bad })).rejects.toThrow(/PUBLIC_URL/);
    }
  });

  it("copies an older install's S3 values to the Storage page once, and still serves what is on disk", async () => {
    const url = freshDatabaseUrl();
    const before = await start({ DATABASE_URL: url });
    await putOnDisk(before, "old.mp3");
    const settings = before.services.usage.settings;
    await settings.save("storage", { ...(await settings.get("storage")), primarySoftCapBytes: 1_000 });

    const after = await start({ DATABASE_URL: url, ...S3_SETTINGS });
    const storage = after.services.storage;
    if (!storage || after.media === null) throw new Error("storage expected");
    expect((await storage.listTargets()).map((t) => [t.targetId, t.enabled, t.softCapBytes])).toEqual([["local", false, 1_000], ["primary", true, 1_000]]);
    expect((await storage.selectWritableTarget(1)).targetId).toBe("primary");
    expect(await storage.head("local", "old.mp3")).toMatchObject({ bytes: 3 });
    expect(storage.getPublicUrl("local", "old.mp3")).toBe("/media/old.mp3");
    expect((await after.media(new Request("http://x/media/old.mp3"))).status).toBe(200);
    expect(storage.getPublicUrl("primary", "a.mp3")).toBe("https://cdn.example.test/a.mp3");

    // The values are gone from the host; the storage stays, and removing it on the website is final.
    const later = await start({ DATABASE_URL: url });
    await later.services.storage?.refresh?.(true);
    expect((await later.services.storage?.listTargets())?.map((t) => t.targetId)).toEqual(["local", "primary"]);
    await later.services.usage.database.execute("DELETE FROM storage_targets WHERE id = 'primary'");
    const again = await start({ DATABASE_URL: url, ...S3_SETTINGS });
    expect((await again.services.storage?.listTargets())?.map((t) => t.targetId)).toEqual(["local"]);
  });

  it("refuses several instances on a SQLite file, and keeps no files on any one instance's disk", async () => {
    const file = freshDatabaseUrl();
    await expect(buildNodeRuntime({ DATABASE_URL: file, INSTANCE_COUNT: "2" })).rejects.toThrow(/file: database cannot be shared/);
    await expect(buildNodeRuntime({ INSTANCE_COUNT: "2" })).rejects.toThrow(/file: database cannot be shared/);
    for (const bad of ["0", "-1", "two", "1.5"]) {
      await expect(buildNodeRuntime({ DATABASE_URL: file, INSTANCE_COUNT: bad })).rejects.toThrow(/INSTANCE_COUNT must be/);
    }
    await start({ INSTANCE_COUNT: "1" });
  });

  it("keeps public answers for a short while", async () => {
    const runtime = await start();
    const ask = () => runtime.app.fetch(new Request("https://euno.test/api/station-settings?junk=1"));
    expect((await ask()).headers.get("age")).toBeNull();
    expect((await ask()).headers.get("age")).not.toBeNull();
    // Private answers are never kept.
    expect((await runtime.app.fetch(new Request("https://euno.test/api/clock"))).headers.get("age")).toBeNull();
  });

  it("fails at start with a plain message on a bad database address", async () => {
    await expect(buildNodeRuntime({ DATABASE_URL: "postgres://x" })).rejects.toThrow(ConfigError);
  });

  it("shows stored bytes per storage and voice data among the usage sources", async () => {
    const runtime = await start(S3_SETTINGS);
    const rows = (await runtime.services.usage.evaluator.overview()).rows;
    expect(rows.filter((row) => row.source.metric === "storage.bytes").map((row) => [row.source.provider, row.source.window, row.decision.used])).toEqual([["local", "current", 0], ["primary", "current", 0]]);
    expect(rows.filter((row) => row.source.metric === "voice.egress_bytes").map((row) => row.source.provider).sort()).toEqual(["cloudflare", "daily", "livekit"]);
  });

  it("reads the storage and Turnstile timeouts from the admin settings on every call", async () => {
    const runtime = await start();
    const usage = runtime.services.usage;
    const hang: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    const storage = createObjectStorage({ secret: null, own: S3_TARGET, usage, fetchFn: hang });
    const guard = createBotGuard({ secretKey: "s", usage, fetchFn: hang });
    const server = await usage.settings.get("server");
    await usage.settings.save("server", { ...server, storageRequestTimeoutMs: 100, turnstileTimeoutMs: 100 });
    const started = Date.now();
    await expect(storage.head("primary", "a.opus")).rejects.toThrow();
    expect((await guard.verifyToken("t", "actor")).verified).toBe(false);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("counts open upload reservations as used bytes, and the admin's storage cap decides", async () => {
    const runtime = await start();
    const settings = runtime.services.usage.settings;
    await settings.save("storage", { ...(await settings.get("storage")), primarySoftCapBytes: 1_000 });
    const storage = createObjectStorage({ secret: null, own: S3_TARGET, usage: runtime.services.usage });
    expect((await storage.selectWritableTarget(1_000)).targetId).toBe("primary");
    await runtime.services.usage.database.execute(
      "INSERT INTO pending_uploads (id, target_id, object_key, expected_bytes, content_type, created_by_user_id, expires_at_utc_ms, created_at_utc_ms) VALUES ('p','primary','k',600,'audio/ogg','u',9999999999999,0)",
    );
    await runtime.services.usage.database.execute(
      "INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES ('o','primary','k2','h',300,'audio/ogg',1,0)",
    );
    await expect(storage.selectWritableTarget(101)).rejects.toThrow();
    expect((await storage.selectWritableTarget(100)).targetId).toBe("primary");
    await settings.save("storage", { ...(await settings.get("storage")), primarySoftCapBytes: 5_000 });
    expect((await storage.selectWritableTarget(101)).targetId).toBe("primary");
    await settings.save("storage", { ...(await settings.get("storage")), primaryEnabled: false });
    await expect(storage.selectWritableTarget(1)).rejects.toThrow();
  });
});
