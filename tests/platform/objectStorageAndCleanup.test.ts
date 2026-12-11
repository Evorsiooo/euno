import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ExpiredDataSweeper } from "../../platform/adapters/cleanup/ExpiredDataSweeper";
import { MultiBucketObjectStorage } from "../../platform/adapters/cloudflare/MultiBucketObjectStorage";
import type { S3SigV4Config } from "../../platform/adapters/cloudflare/sigV4";
import { LocalDatabase } from "../../platform/adapters/local/LocalDatabase";
import { LocalObjectStorage } from "../../platform/adapters/local/LocalObjectStorage";
import type { StorageTargetConfig } from "../../platform/contracts";

const S3_CONFIG: S3SigV4Config = {
  endpointUrl: "https://s3.us-west-004.backblazeb2.com", region: "us-west-004", bucketName: "euno-overflow",
  accessKeyId: "AKIAEXAMPLE123", secretAccessKey: "super-secret-signing-key-for-sigv4-tests",
};

const B2_TARGET: StorageTargetConfig = { targetId: "b2-overflow", provider: "b2", publicBaseUrl: "https://cdn-b2.example.com/", softCapBytes: 1_000, priority: 2, enabled: true };
const DISABLED_TARGET: StorageTargetConfig = { targetId: "disabled-target", provider: "s3", publicBaseUrl: "https://disabled.example.com", softCapBytes: 10_000, priority: 0, enabled: false };
const R2_TARGET: StorageTargetConfig = { targetId: "r2-primary", provider: "r2", publicBaseUrl: "https://cdn-r2.example.com/", softCapBytes: 100, priority: 1, enabled: true };

function requestToUrl(input: string | URL | Request): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.href : input.url;
}

function createMockR2Bucket(store: Map<string, { bytes: Uint8Array; contentType: string }>): R2Bucket {
  return {
    async head(key: string) {
      const item = store.get(key);
      if (!item) return null;
      return { key, size: item.bytes.byteLength, etag: `"r2-${item.bytes.byteLength}"`, httpMetadata: { contentType: item.contentType } } as unknown as R2Object;
    },
    async get(key: string, options?: R2GetOptions) {
      const item = store.get(key);
      if (!item) return null;
      const range = options?.range as { offset?: number; length?: number } | undefined;
      const slice = item.bytes.slice(range?.offset ?? 0, (range?.offset ?? 0) + (range?.length ?? item.bytes.byteLength));
      return { key, size: slice.byteLength, async arrayBuffer() { return slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength); } } as unknown as R2ObjectBody;
    },
    async delete(keys: string | string[]) {
      for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k);
    },
  } as unknown as R2Bucket;
}

function applyBaselineMigrations(db: LocalDatabase): void {
  const dir = path.resolve("drizzle/migrations");
  for (const file of ["0000_married_madrox.sql", "0001_dapper_harry_osborn.sql", "0004_sql_coordinator_tables.sql"]) {
    const raw = fs.readFileSync(path.join(dir, file), "utf8");
    db.execRaw(raw.replaceAll("--> statement-breakpoint", ""));
  }
}

describe("LocalObjectStorage", () => {
  it("routes uploads by priority overflow and throws when all enabled targets are full", async () => {
    const storage = new LocalObjectStorage({ targets: [B2_TARGET, DISABLED_TARGET, R2_TARGET] });
    expect((await storage.selectWritableTarget(100)).targetId).toBe("r2-primary");
    await storage.putObject("r2-primary", "tracks/a.opus", new Uint8Array(60), { contentType: "audio/ogg" });
    expect((await storage.selectWritableTarget(40)).targetId).toBe("r2-primary");
    expect((await storage.selectWritableTarget(41)).targetId).toBe("b2-overflow");

    await storage.putObject("b2-overflow", "tracks/b.opus", new Uint8Array(950));
    await expect(storage.selectWritableTarget(51)).rejects.toThrow(/No enabled writable/);
    await expect(storage.selectWritableTarget(-1)).rejects.toThrow(RangeError);
  });

  it("enforces write-once ifNoneMatchStar, presign constraints, head, readRange, delete, and publicUrl", async () => {
    let now = 1_700_000_000_000;
    const storage = new LocalObjectStorage({ targets: [R2_TARGET, B2_TARGET], nowFn: () => now });
    const payload = new Uint8Array([10, 20, 30, 40, 50]);

    const grant = await storage.createPresignedPut({ targetId: "r2-primary", key: "audio/track 1.opus", contentType: "audio/ogg", maxBytes: 10, expiresInSeconds: 60, ifNoneMatchStar: true });
    expect((await storage.putFromPresignedUrl(grant.uploadUrl, payload, "audio/ogg")).bytes).toBe(5);
    await expect(storage.putFromPresignedUrl(grant.uploadUrl, payload, "audio/ogg")).rejects.toThrow();

    const grant2 = await storage.createPresignedPut({ targetId: "r2-primary", key: "audio/track 1.opus", contentType: "audio/ogg", maxBytes: 10, expiresInSeconds: 60, ifNoneMatchStar: true });
    await expect(storage.putFromPresignedUrl(grant2.uploadUrl, payload, "audio/ogg")).rejects.toThrow(/PreconditionFailed/);
    await expect(storage.putObject("r2-primary", "audio/track 1.opus", payload, { ifNoneMatchStar: true })).rejects.toThrow(/PreconditionFailed/);

    const smallGrant = await storage.createPresignedPut({ targetId: "r2-primary", key: "audio/other.opus", contentType: "audio/ogg", maxBytes: 4, expiresInSeconds: 10, ifNoneMatchStar: false });
    await expect(storage.putFromPresignedUrl(smallGrant.uploadUrl, payload, "audio/ogg")).rejects.toThrow(/maxBytes/);

    const expGrant = await storage.createPresignedPut({ targetId: "r2-primary", key: "audio/other.opus", contentType: "audio/ogg", maxBytes: 10, expiresInSeconds: 10, ifNoneMatchStar: false });
    now += 10_001;
    await expect(storage.putFromPresignedUrl(expGrant.uploadUrl, payload, "audio/ogg")).rejects.toThrow(/expired/);

    expect((await storage.head("r2-primary", "audio/track 1.opus"))?.contentType).toBe("audio/ogg");
    expect(await storage.head("r2-primary", "audio/missing.opus")).toBeNull();
    expect(await storage.readRange("r2-primary", "audio/track 1.opus", { startByte: 1, endByte: 3 })).toEqual(
      new Uint8Array([20, 30, 40]),
    );
    expect(await storage.readRange("r2-primary", "audio/track 1.opus", { startByte: 10, endByte: 15 })).toEqual(
      new Uint8Array(0),
    );
    await expect(storage.readRange("r2-primary", "audio/track 1.opus", { startByte: 3, endByte: 1 })).rejects.toThrow(
      RangeError,
    );
    await expect(storage.readRange("r2-primary", "../escape", { startByte: 0, endByte: 1 })).rejects.toThrow();
    await expect(storage.putObject("r2-primary", "bad\x00key", payload)).rejects.toThrow(/control/);
    await expect(storage.putObject("r2-primary", "bad\nkey", payload)).rejects.toThrow(/control/);
    await expect(storage.head("r2-primary", "bad\x7fkey")).rejects.toThrow(/control/);

    expect(storage.getPublicUrl("r2-primary", "audio/track 1.opus")).toBe(
      "https://cdn-r2.example.com/audio/track%201.opus",
    );
    await storage.delete("r2-primary", "audio/track 1.opus");
    expect(await storage.head("r2-primary", "audio/track 1.opus")).toBeNull();
  });
});

describe("MultiBucketObjectStorage & SigV4", () => {
  it("spills across priority targets and signs SigV4 presigned PUTs with if-none-match", async () => {
    const used = new Map<string, number>([["r2-primary", 80], ["b2-overflow", 200]]);
    const r2Store = new Map<string, { bytes: Uint8Array; contentType: string }>([
      ["art/cover.webp", { bytes: new Uint8Array([1, 2, 3, 4, 5, 6]), contentType: "image/webp" }],
    ]);
    const fixedNow = Date.UTC(2026, 3, 5, 12, 0, 0);

    const storage = new MultiBucketObjectStorage({
      targets: [
        { config: R2_TARGET, bucket: createMockR2Bucket(r2Store) },
        { config: B2_TARGET, s3: S3_CONFIG },
        { config: DISABLED_TARGET, s3: S3_CONFIG },
      ],
      getTargetUsedBytes: async (id) => used.get(id) ?? 0,
      fetchFn: vi.fn<typeof fetch>(),
      nowFn: () => fixedNow,
    });

    expect((await storage.selectWritableTarget(20)).targetId).toBe("r2-primary");
    expect((await storage.selectWritableTarget(21)).targetId).toBe("b2-overflow");
    used.set("r2-primary", 100);
    used.set("b2-overflow", 1_000);
    await expect(storage.selectWritableTarget(1)).rejects.toThrow(/No enabled writable/);

    await expect(
      storage.createPresignedPut({
        targetId: "r2-primary",
        key: "tracks/x.opus",
        contentType: "audio/ogg",
        maxBytes: 1024,
        expiresInSeconds: 300,
        ifNoneMatchStar: true,
      }),
    ).rejects.toThrow(/lacks S3 SigV4/);

    const signed = await storage.createPresignedPut({
      targetId: "b2-overflow",
      key: "tracks/hello world.opus",
      contentType: "audio/ogg",
      maxBytes: 2048,
      expiresInSeconds: 300,
      ifNoneMatchStar: true,
    });
    const url = new URL(signed.uploadUrl);
    expect(url.pathname).toBe("/euno-overflow/tracks/hello%20world.opus");
    expect(url.searchParams.get("X-Amz-Algorithm")).toBe("AWS4-HMAC-SHA256");
    expect(url.searchParams.get("X-Amz-Credential")).toBe("AKIAEXAMPLE123/20260405/us-west-004/s3/aws4_request");
    expect(url.searchParams.get("X-Amz-Date")).toBe("20260405T120000Z");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host;if-none-match");
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);

    const mutablePut = await storage.createPresignedPut({
      targetId: "b2-overflow",
      key: "tracks/mutable.opus",
      contentType: "audio/ogg",
      maxBytes: 2048,
      expiresInSeconds: 300,
      ifNoneMatchStar: false,
    });
    expect(new URL(mutablePut.uploadUrl).searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host");

    expect((await storage.head("r2-primary", "art/cover.webp"))?.bytes).toBe(6);
    expect(await storage.readRange("r2-primary", "art/cover.webp", { startByte: 2, endByte: 4 })).toEqual(
      new Uint8Array([3, 4, 5]),
    );
    expect(storage.getPublicUrl("r2-primary", "art/cover.webp")).toBe("https://cdn-r2.example.com/art/cover.webp");
    await storage.delete("r2-primary", "art/cover.webp");
    expect(await storage.head("r2-primary", "art/cover.webp")).toBeNull();
  });

  it("handles S3 HEAD, Range GET, DELETE, and error statuses via fetch spy", async () => {
    const fetchSpy = vi.fn<typeof fetch>(async (input, init) => {
      const targetUrl = requestToUrl(input);
      const headers = new Headers(init?.headers);
      expect(headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 Credential=/);
      if (init?.method === "HEAD") {
        return targetUrl.endsWith("/missing")
          ? new Response(null, { status: 404 })
          : new Response(null, { status: 200, headers: { "content-length": "42", etag: '"e1"' } });
      }
      if (init?.method === "GET") {
        expect(headers.get("range")).toBe("bytes=0-3");
        if (targetUrl.endsWith("/oob")) return new Response(null, { status: 416 });
        if (targetUrl.endsWith("/full-200")) return new Response(new Uint8Array(64), { status: 200 });
        if (targetUrl.endsWith("/huge-hdr")) {
          return new Response(new Uint8Array([1, 2, 3, 4]), { status: 206, headers: { "content-length": "99" } });
        }
        if (targetUrl.endsWith("/bad-range")) {
          return new Response(new Uint8Array([1, 2, 3, 4]), { status: 206, headers: { "content-range": "bytes 0-99/200" } });
        }
        if (targetUrl.endsWith("/huge-stream")) {
          return new Response(new ReadableStream({
            start(c) { c.enqueue(new Uint8Array([1, 2, 3])); c.enqueue(new Uint8Array([4, 5])); c.close(); },
          }), { status: 206 });
        }
        return new Response(new Uint8Array([9, 8, 7, 6]), { status: 206 });
      }
      return new Response(null, { status: 204 });
    });

    const storage = new MultiBucketObjectStorage({
      targets: [{ config: B2_TARGET, s3: S3_CONFIG }],
      getTargetUsedBytes: async () => 0,
      fetchFn: fetchSpy,
      nowFn: () => Date.UTC(2026, 3, 5, 12, 0, 0),
    });

    expect((await storage.head("b2-overflow", "track.opus"))?.bytes).toBe(42);
    expect(await storage.head("b2-overflow", "missing")).toBeNull();
    expect(await storage.readRange("b2-overflow", "track.opus", { startByte: 0, endByte: 3 })).toEqual(
      new Uint8Array([9, 8, 7, 6]),
    );
    await expect(storage.readRange("b2-overflow", "oob", { startByte: 0, endByte: 3 })).rejects.toThrow(/416/);
    await expect(storage.readRange("b2-overflow", "full-200", { startByte: 0, endByte: 3 })).rejects.toThrow(/206/);
    await expect(storage.readRange("b2-overflow", "huge-hdr", { startByte: 0, endByte: 3 })).rejects.toThrow(/content-length/);
    await expect(storage.readRange("b2-overflow", "bad-range", { startByte: 0, endByte: 3 })).rejects.toThrow(/content-range/);
    await expect(storage.readRange("b2-overflow", "huge-stream", { startByte: 0, endByte: 3 })).rejects.toThrow(/exceeded expected 4 bytes/);
    await storage.delete("b2-overflow", "track.opus");
    expect(fetchSpy).toHaveBeenCalledTimes(9);
  });
});

describe("ExpiredDataSweeper", () => {
  it("sweeps expired pending_uploads, preserves committed objects and active leases, and cleans stale leases", async () => {
    const db = new LocalDatabase();
    applyBaselineMigrations(db);
    const storage = new LocalObjectStorage({ targets: [R2_TARGET, B2_TARGET] });
    const now = 1_700_000_100_000;
    const insertPending = `INSERT INTO pending_uploads (id, target_id, object_key, expected_bytes, content_type, created_by_user_id, expires_at_utc_ms, created_at_utc_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;

    try {
      await storage.putObject("r2-primary", "orphans/1.opus", new Uint8Array([1, 2]));
      await storage.putObject("r2-primary", "orphans/2.opus", new Uint8Array([3, 4]));
      await storage.putObject("r2-primary", "committed/3.opus", new Uint8Array([5, 6]));
      await storage.putObject("r2-primary", "active/4.opus", new Uint8Array([7, 8]));

      await db.batch([
        {
          sql: `INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          params: ["so-1", "r2-primary", "committed/3.opus", "hash3", 2, "audio/ogg", 1, now - 10_000],
        },
        { sql: insertPending, params: ["pu-1", "r2-primary", "orphans/1.opus", 2, "audio/ogg", "u1", now - 500, now - 5_000] },
        { sql: insertPending, params: ["pu-2", "r2-primary", "orphans/2.opus", 2, "audio/ogg", "u1", now, now - 5_000] },
        { sql: insertPending, params: ["pu-3", "r2-primary", "committed/3.opus", 2, "audio/ogg", "u1", now - 100, now - 5_000] },
        { sql: insertPending, params: ["pu-4", "r2-primary", "active/4.opus", 2, "audio/ogg", "u1", now + 60_000, now - 1_000] },
        {
          sql: `INSERT INTO channel_leases (channel_id, holder_id, session_id, acquired_at_utc_ms, expires_at_utc_ms) VALUES (?, ?, ?, ?, ?)`,
          params: ["ch-stale", "dj-old", "s1", now - 5_000, now],
        },
        {
          sql: `INSERT INTO channel_leases (channel_id, holder_id, session_id, acquired_at_utc_ms, expires_at_utc_ms) VALUES (?, ?, ?, ?, ?)`,
          params: ["ch-live", "dj-now", "s2", now - 1_000, now + 30_000],
        },
      ]);

      const cleanup = new ExpiredDataSweeper({ db, storage, batchSize: 2, expiryGraceMs: 0 });
      expect(await cleanup.runSweep(now)).toEqual({ expiredUploadsSwept: 3, staleLeasesCleared: 1, expiredRateLimitsCleared: 0 });

      expect(await storage.head("r2-primary", "orphans/1.opus")).toBeNull();
      expect(await storage.head("r2-primary", "orphans/2.opus")).toBeNull();
      expect(await storage.head("r2-primary", "committed/3.opus")).not.toBeNull();
      expect(await storage.head("r2-primary", "active/4.opus")).not.toBeNull();
      expect((await db.query<{ id: string }>("SELECT id FROM pending_uploads")).rows.map((r) => r.id)).toEqual(["pu-4"]);
      expect((await db.query<{ channel_id: string }>("SELECT channel_id FROM channel_leases")).rows.map((r) => r.channel_id)).toEqual(["ch-live"]);
    } finally {
      db.close();
    }
  });

  it("enforces default 5s grace buffer, caps IN params at 50, and advances past poison rows", async () => {
    const db = new LocalDatabase();
    applyBaselineMigrations(db);
    const storage = new LocalObjectStorage({ targets: [R2_TARGET] });
    const now = 1_700_000_200_000;
    const insertPending = `INSERT INTO pending_uploads (id, target_id, object_key, expected_bytes, content_type, created_by_user_id, expires_at_utc_ms, created_at_utc_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
    let maxInParams = 0;
    const origExecute = db.execute.bind(db);
    db.execute = (sql, params) => {
      if (sql.startsWith("DELETE FROM pending_uploads WHERE id IN") && params) {
        maxInParams = Math.max(maxInParams, params.length);
      }
      return origExecute(sql, params);
    };

    try {
      await db.execute(
        `INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ["so-ok", "r2-primary", "committed/ok.opus", "h1", 2, "audio/ogg", 1, now - 30_000],
      );
      await db.execute(insertPending, ["pu-poison-1", "unknown-target", "orphans/err1.opus", 2, "audio/ogg", "u1", now - 20_000, now - 25_000]);
      await db.execute(insertPending, ["pu-poison-2", "unknown-target", "orphans/err2.opus", 2, "audio/ogg", "u1", now - 20_000, now - 25_000]);
      await db.execute(insertPending, ["pu-grace", "r2-primary", "committed/ok.opus", 2, "audio/ogg", "u1", now - 1_000, now - 25_000]);
      const stmts = Array.from({ length: 55 }, (_, i) => ({
        sql: insertPending,
        params: [`pu-ok-${String(i).padStart(2, "0")}`, "r2-primary", "committed/ok.opus", 2, "audio/ogg", "u1", now - 10_000, now - 25_000],
      }));
      await db.batch(stmts);

      // Even when batchSize=2 encounters an all-poison first batch, cursor advances and sweeps all 55 healthy rows.
      await expect(new ExpiredDataSweeper({ db, storage, batchSize: 2 }).runSweep(now)).rejects.toThrow(AggregateError);
      expect(maxInParams).toBeGreaterThan(0);
      expect(maxInParams).toBeLessThanOrEqual(50);

      // Also verify <= 50 IN-clause chunking when batchSize > 50 returns > 50 deletable rows in one batch.
      await db.batch(stmts);
      maxInParams = 0;
      await expect(new ExpiredDataSweeper({ db, storage, batchSize: 100 }).runSweep(now)).rejects.toThrow(AggregateError);
      expect(maxInParams).toBe(50);

      const remaining = (await db.query<{ id: string }>("SELECT id FROM pending_uploads ORDER BY id ASC")).rows.map((r) => r.id);
      expect(remaining).toEqual(["pu-grace", "pu-poison-1", "pu-poison-2"]);
    } finally {
      db.close();
    }
  });
});
