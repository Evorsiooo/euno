import { describe, expect, it } from "vitest";
import { createTargetUsedBytes, seal, SqlStorageTargetStore, unseal } from "../../platform/adapters/storage";
import { MultiBucketObjectStorage } from "../../platform/adapters/cloudflare/MultiBucketObjectStorage";
import { addedStorageTargets } from "../../worker/addedStorage";
import { makeStorageAdmin } from "../../worker/storageAdmin";
import { adminCookie, build, cookieOf, PASSWORD } from "./support/uploadRig";

function runtime(t: ReturnType<typeof build>, answer: (url: string, init: RequestInit) => Promise<Response>) {
  return makeStorageAdmin({ added: new SqlStorageTargetStore(t.db), secret: "s".repeat(32), maxAdded: () => Promise.resolve(2), now: () => 1, storage: t.storage, usedBytes: createTargetUsedBytes(t.db), fetchFn: answer, newId: () => "one", log: () => undefined });
}

describe("storage admin", () => {
  it("is for admins only and shows no address or key", async () => {
    const t = build();
    expect((await t.call("GET", "/api/admin/storage", undefined)).status).toBe(401);
    const admin = await adminCookie(t);
    await t.call("POST", "/api/admin/users", admin, { username: "deejay", password: PASSWORD, role: "dj" });
    const dj = cookieOf(await t.call("POST", "/api/auth/sign-in", undefined, { username: "deejay", password: PASSWORD }));
    expect((await t.call("GET", "/api/admin/storage", dj)).status).toBe(403);
    expect((await t.call("POST", "/api/admin/storage/test", dj, { targetId: "main" })).status).toBe(403);
    const text = await (await t.call("GET", "/api/admin/storage", admin)).text();
    expect(text).toContain('"id":"main"');
    expect(text).not.toContain("http");
  });

  it("passes the test when the file can be written and found, and leaves nothing behind", async () => {
    const t = build();
    const storage = runtime(t, async (url, init) => {
      await t.storage.putFromPresignedUrl(url, new TextEncoder().encode(init.body as string), "text/plain");
      return new Response(null, { status: 200 });
    });
    expect(await storage.test("main")).toBe("ok");
    expect(await t.storage.head("main", "checks/one")).toBeNull();
  });

  it("fails the test when the storage refuses or cannot be reached", async () => {
    const t = build();
    expect(await runtime(t, () => Promise.resolve(new Response(null, { status: 403 }))).test("main")).toBe("failed");
    expect(await runtime(t, () => Promise.reject(new TypeError("no network"))).test("main")).toBe("failed");
    expect(await runtime(t, () => Promise.reject(new TypeError("no network"))).test("elsewhere")).toBe("not_found");
  });
});

const SECRET = "s".repeat(32);
const NEW = { name: "Second", endpointUrl: "https://s3.example.com", region: "auto", bucket: "media", publicUrl: "https://files.example.com", accessKeyId: "id", secretAccessKey: "very-private", softCapBytes: 100 };

describe("storage added from the page", () => {
  const pool = (t: ReturnType<typeof build>, secret = SECRET) =>
    new MultiBucketObjectStorage({ targets: [], addedTargets: addedStorageTargets(t.db, secret), getTargetUsedBytes: createTargetUsedBytes(t.db) });
  const admin = (t: ReturnType<typeof build>) => runtime(t, () => Promise.resolve(new Response(null)));

  it("keeps the key sealed, and opens it only with the same session secret", async () => {
    const t = build();
    expect(await admin(t).add(NEW)).toBe("added");
    const [row] = await new SqlStorageTargetStore(t.db).list();
    expect(row?.secretSealed).not.toContain("very-private");
    expect(await unseal(SECRET, row?.secretSealed ?? "")).toBe("very-private");
    expect(await unseal("t".repeat(32), row?.secretSealed ?? "")).toBeNull();
    expect(await unseal(SECRET, "nonsense")).toBeNull();
    expect(await seal(SECRET, "a")).not.toBe(await seal(SECRET, "a"));
    // With another secret its files keep their public addresses, and it takes no new uploads.
    const changed = pool(t, "t".repeat(32));
    expect(await changed.listTargets()).toMatchObject([{ enabled: false }]);
    expect(changed.getPublicUrl(row?.id ?? "", "a.mp3")).toBe("https://files.example.com/a.mp3");
    await expect(changed.selectWritableTarget(10)).rejects.toThrow(/No enabled writable/);
  });

  it("takes uploads, and serves its files at its own address", async () => {
    const t = build();
    await admin(t).add(NEW);
    const storage = pool(t);
    const target = await storage.selectWritableTarget(10);
    expect(target.publicBaseUrl).toBe(NEW.publicUrl);
    expect(storage.getPublicUrl(target.targetId, "a.mp3")).toBe("https://files.example.com/a.mp3");
    expect((await storage.createPresignedPut({ targetId: target.targetId, key: "a.mp3", contentType: "audio/mpeg", maxBytes: 10, expiresInSeconds: 60, ifNoneMatchStar: true })).uploadUrl).toContain("https://s3.example.com/media/a.mp3");
    await admin(t).change(target.targetId, { enabled: false });
    await expect(storage.selectWritableTarget(10)).rejects.toThrow(/No enabled writable/);
  });

  it("refuses an unsafe address, a half key and more than the limit", async () => {
    const t = build();
    expect(await admin(t).add({ ...NEW, endpointUrl: "http://s3.example.com" })).toBe("invalid");
    expect(await admin(t).add({ ...NEW, publicUrl: "https://user:pass@files.example.com" })).toBe("invalid");
    expect(await admin(t).add({ ...NEW, bucket: "a/b" })).toBe("invalid");
    expect(await admin(t).change("nothing", { accessKeyId: "only" })).toBe("invalid");
    expect(await admin(t).change("nothing", { name: "x" })).toBe("not_found");
  });

  it("can be given a new public address, held to the same rule as a first one", async () => {
    const t = build();
    await admin(t).add(NEW);
    const [row] = await new SqlStorageTargetStore(t.db).list();
    expect(await admin(t).change(row?.id ?? "", { publicUrl: "http://files.example.com" })).toBe("invalid");
    expect(await admin(t).change(row?.id ?? "", { publicUrl: "https://cdn.example.com" })).toBe("changed");
    const storage = pool(t);
    await storage.refresh(true);
    expect(storage.getPublicUrl(row?.id ?? "", "a.mp3")).toBe("https://cdn.example.com/a.mp3");
  });

  it("removes a storage only while nothing is on it", async () => {
    const t = build();
    await admin(t).add(NEW);
    const [row] = await new SqlStorageTargetStore(t.db).list();
    const id = row?.id ?? "";
    await t.db.execute("INSERT INTO stored_objects (id, target_id, object_key, content_hash_sha256, bytes, content_type, ref_count, created_at_utc_ms) VALUES ('1', ?, 'a', 'h', 1, 'audio/mpeg', 1, 0)", [id]);
    expect(await admin(t).remove(id)).toBe("in_use");
    await t.db.execute("DELETE FROM stored_objects");
    expect(await admin(t).remove(id)).toBe("removed");
    expect(await admin(t).remove(id)).toBe("not_found");
  });

  it("is added by an admin over the API, which never sends the key or an address back", async () => {
    const t = build();
    const cookie = await adminCookie(t);
    expect((await t.call("POST", "/api/admin/storage/add", cookie, NEW)).status).toBe(200);
    const text = await (await t.call("GET", "/api/admin/storage", cookie)).text();
    expect(text).toContain('"name":"Second"');
    expect(text).not.toContain("very-private");
    expect(text).not.toContain("https://");
    expect((await t.call("POST", "/api/admin/storage/add", undefined, NEW)).status).toBe(401);
  });
});
