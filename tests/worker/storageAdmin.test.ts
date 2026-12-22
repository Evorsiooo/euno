import { describe, expect, it } from "vitest";
import { createTargetUsedBytes } from "../../platform/adapters/storage";
import { makeStorageAdmin } from "../../worker/storageAdmin";
import { adminCookie, build, cookieOf, PASSWORD } from "./support/uploadRig";

function runtime(t: ReturnType<typeof build>, answer: (url: string, init: RequestInit) => Promise<Response>) {
  return makeStorageAdmin({ storage: t.storage, usedBytes: createTargetUsedBytes(t.db), fetchFn: answer, newId: () => "one", log: () => undefined });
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
