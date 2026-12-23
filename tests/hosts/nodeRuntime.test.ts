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

async function start(extra: Record<string, string> = {}, fetchFn?: typeof fetch): Promise<NodeRuntime> {
  const runtime = await buildNodeRuntime(
    { DATABASE_URL: freshDatabaseUrl(), SESSION_SECRET: "euno-session-secret-0123456789abcdef", ...extra },
    { log: () => undefined, ...(fetchFn === undefined ? {} : { fetchFn }) },
  );
  runtimes.push(runtime);
  return runtime;
}

// Each start applies every migration to a real database file; on a slow CI disk that alone can pass 5 seconds.
describe("Node host runtime", { timeout: 30_000 }, () => {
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

  it("starts without storage set at install: there is none to write to until an admin adds one", async () => {
    const runtime = await start();
    expect(await runtime.services.storage?.listTargets()).toEqual([]);
    // Cleanup runs all the same: storage added from the page needs it, and with none there is nothing it can delete.
    expect(runtime.services.cleanup).not.toBeNull();
  });

  it("fails at start with a plain message on a bad database address or half-set storage", async () => {
    await expect(buildNodeRuntime({ DATABASE_URL: "postgres://x" })).rejects.toThrow(ConfigError);
    await expect(buildNodeRuntime({ DATABASE_URL: "file:./x.db", S3_BUCKET: "media" })).rejects.toThrow(/Storage is partly set up; also set: S3_ENDPOINT_URL/);
    await expect(buildNodeRuntime({ DATABASE_URL: "file:./x.db", ...S3_SETTINGS, S3_ENDPOINT_URL: "ftp://x" })).rejects.toThrow(ConfigError);
  });

  it("reads the storage and Turnstile timeouts from the admin settings on every call", async () => {
    const runtime = await start();
    const usage = runtime.services.usage;
    const hang: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    const { parseS3Target } = await import("../../worker/storageConfig");
    const target = parseS3Target(S3_SETTINGS);
    if (target === null) throw new Error("target expected");
    const storage = createObjectStorage({ secret: null, target, usage, fetchFn: hang });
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
    const { parseS3Target } = await import("../../worker/storageConfig");
    const target = parseS3Target(S3_SETTINGS);
    if (target === null) throw new Error("target expected");
    const settings = runtime.services.usage.settings;
    await settings.save("storage", { ...(await settings.get("storage")), primarySoftCapBytes: 1_000 });
    const storage = createObjectStorage({ secret: null, target, usage: runtime.services.usage });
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
