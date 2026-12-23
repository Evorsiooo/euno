import { describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  DurableObject: class DurableObject<TEnv = unknown> {
    constructor(protected readonly ctx: DurableObjectState, protected readonly env: TEnv) {}
  },
}));

import { LocalDatabase } from "../../platform/adapters/local";
import { SettingsService } from "../../platform/adapters/settings";
import { createTargetUsedBytes } from "../../platform/adapters/storage";
import { BUNDLED_MIGRATIONS } from "../../platform/db/bundledMigrations";
import { applyMigrations } from "../../platform/db/migrator";
import { SETTINGS_GROUPS } from "../../platform/settings";
import { ConfigError } from "../../worker/config";
import { R2_PRIMARY_TARGET_ID, createR2Storage, parseR2Config } from "../../hosts/cloudflare/r2Storage";

const S3 = {
  R2_ACCOUNT_ID: "acct",
  R2_BUCKET_NAME: "media",
  R2_ACCESS_KEY_ID: "key",
  R2_SECRET_ACCESS_KEY: "secret",
};

describe("parseR2Config", () => {
  it("is off when nothing is set, and read-only storage with just the public address", () => {
    expect(parseR2Config({})).toBeNull();
    expect(parseR2Config({ R2_PUBLIC_URL: "  " })).toBeNull();
    expect(parseR2Config({ R2_PUBLIC_URL: "https://media.example.com" })).toEqual({ publicUrl: "https://media.example.com", s3: null });
  });

  it("turns uploads on with all four S3 values", () => {
    expect(parseR2Config({ R2_PUBLIC_URL: "https://m.example.com", ...S3 })?.s3).toEqual({
      endpointUrl: "https://acct.r2.cloudflarestorage.com",
      region: "auto",
      bucketName: "media",
      accessKeyId: "key",
      secretAccessKey: "secret",
    });
  });

  it("fails at start on a partly set up or malformed value, naming the setting", () => {
    expect(() => parseR2Config({ R2_PUBLIC_URL: "https://m.example.com", R2_ACCOUNT_ID: "a" })).toThrow(/R2_BUCKET_NAME/);
    expect(() => parseR2Config(S3)).toThrow(/R2_PUBLIC_URL/);
    expect(() => parseR2Config({ R2_PUBLIC_URL: "not a url" })).toThrow(ConfigError);
    expect(() => parseR2Config({ R2_PUBLIC_URL: "ftp://x.example.com" })).toThrow(/https/);
  });
});

async function setup() {
  const db = new LocalDatabase();
  await applyMigrations(db, BUNDLED_MIGRATIONS);
  const settings = new SettingsService(db);
  const head = vi.fn(async () => ({ key: "k", size: 5, etag: "e", httpMetadata: { contentType: "audio/ogg" } }));
  const del = vi.fn(async () => undefined);
  const bucket = { head, delete: del } as unknown as R2Bucket;
  return { db, settings, head, del, bucket };
}

describe("createR2Storage", () => {
  it("reads and deletes through the R2 binding and builds public links from the public address", async () => {
    const { db, settings, bucket, head, del } = await setup();
    const storage = createR2Storage({ secret: null, bucket, config: { publicUrl: "https://m.example.com/", s3: null }, database: db, settings });
    expect((await storage.head(R2_PRIMARY_TARGET_ID, "a/b.ogg"))?.bytes).toBe(5);
    await storage.delete(R2_PRIMARY_TARGET_ID, "a/b.ogg");
    expect(head).toHaveBeenCalledWith("a/b.ogg");
    expect(del).toHaveBeenCalledWith("a/b.ogg");
    expect(storage.getPublicUrl(R2_PRIMARY_TARGET_ID, "a/b.ogg")).toBe("https://m.example.com/a/b.ogg");
  });

  it("cannot mint upload links without the S3 values, and can with them", async () => {
    const { db, settings, bucket } = await setup();
    const req = { targetId: R2_PRIMARY_TARGET_ID, key: "k.ogg", contentType: "audio/ogg", maxBytes: 10, expiresInSeconds: 60, ifNoneMatchStar: true };
    const without = createR2Storage({ secret: null, bucket, config: { publicUrl: "https://m.example.com", s3: null }, database: db, settings });
    await expect(without.createPresignedPut(req)).rejects.toThrow(/SigV4/);
    const withS3 = createR2Storage({ secret: null, bucket, config: parseR2Config({ R2_PUBLIC_URL: "https://m.example.com", ...S3 }), database: db, settings });
    const link = await withS3.createPresignedPut(req);
    expect(link.uploadUrl.startsWith("https://acct.r2.cloudflarestorage.com/media/k.ogg?")).toBe(true);
  });

  it("follows the admin's storage settings: size cap counts stored and reserved bytes; off stops uploads", async () => {
    const { db, settings, bucket } = await setup();
    const storage = createR2Storage({ secret: null, bucket, config: { publicUrl: "https://m.example.com", s3: null }, database: db, settings });
    expect((await storage.selectWritableTarget(1)).softCapBytes).toBe(SETTINGS_GROUPS.storage.defaults.primarySoftCapBytes);
    await settings.save("storage", { primaryEnabled: true, primaryPriority: 0, primarySoftCapBytes: 100, maxAddedTargets: 5, warnAtPercent: 90 });
    await db.execute("INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES ('1', ?, 'a', 'h', 60, 'audio/ogg', 1, 0)", [R2_PRIMARY_TARGET_ID]);
    await db.execute("INSERT INTO pending_uploads (id, target_id, object_key, expected_bytes, content_type, created_by_user_id, expires_at_utc_ms, created_at_utc_ms) VALUES ('2', ?, 'b', 30, 'audio/ogg', 'u', 9, 0)", [R2_PRIMARY_TARGET_ID]);
    expect(await createTargetUsedBytes(db)(R2_PRIMARY_TARGET_ID)).toBe(90);
    expect((await storage.selectWritableTarget(10)).targetId).toBe(R2_PRIMARY_TARGET_ID);
    await expect(storage.selectWritableTarget(11)).rejects.toThrow(/No enabled writable/);
    await settings.save("storage", { primaryEnabled: false, primaryPriority: 0, primarySoftCapBytes: 100, maxAddedTargets: 5, warnAtPercent: 90 });
    await expect(storage.selectWritableTarget(1)).rejects.toThrow(/No enabled writable/);
    await expect(storage.createPresignedPut({ targetId: R2_PRIMARY_TARGET_ID, key: "k", contentType: "a/b", maxBytes: 1, expiresInSeconds: 1, ifNoneMatchStar: false })).rejects.toThrow(/disabled/);
  });

  it("used bytes is zero for an empty target", async () => {
    const { db } = await setup();
    expect(await createTargetUsedBytes(db)("nothing")).toBe(0);
  });
});
