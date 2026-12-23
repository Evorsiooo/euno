import { describe, expect, it } from "vitest";
import { createMemoryResponseCache } from "../../hosts/node/responseCache";

let now = 0;
const answer = (body: string, control = "public, max-age=5, stale-while-revalidate=10", headers: Record<string, string> = {}, status = 200) =>
  new Response(body, { status, headers: { "cache-control": control, ...headers } });
const cacheOf = (maxEntries = 10, maxBytes = 10_000) => createMemoryResponseCache(async () => ({ maxEntries, maxBytes }), () => now);

describe("the Node host's answer store", () => {
  it("repeats an answer for its max-age and no longer, saying how old it is", async () => {
    now = 0;
    const cache = cacheOf();
    await cache.put("k", answer("hello"));
    now = 3_500;
    const hit = await cache.match("k");
    expect([await hit?.text(), hit?.headers.get("age"), hit?.headers.get("cache-control")]).toEqual(["hello", "3", "public, max-age=5, stale-while-revalidate=10"]);
    // Read twice: the stored bytes are not used up.
    expect(await (await cache.match("k"))?.text()).toBe("hello");
    now = 5_000;
    expect(await cache.match("k")).toBeNull();
  });

  it("takes s-maxage over max-age", async () => {
    now = 0;
    const cache = cacheOf();
    await cache.put("k", answer("a", "public, max-age=60, s-maxage=1"));
    now = 1_000;
    expect(await cache.match("k")).toBeNull();
  });

  it("keeps nothing that may not be shared", async () => {
    const cache = cacheOf();
    for (const refused of [answer("a", "no-store"), answer("a", "private, max-age=5"), answer("a", "no-cache, max-age=5"), answer("a", "public"), answer("a", "public, max-age=0"), answer("a", "public, max-age=5", { "set-cookie": "s=1" }), answer("a", "public, max-age=5", { vary: "Cookie" }), answer("a", "public, max-age=5", {}, 500)]) {
      await cache.put("k", refused);
      expect(await cache.match("k")).toBeNull();
    }
  });

  it("holds no more answers than allowed, dropping the least recently used", async () => {
    const cache = cacheOf(2);
    await cache.put("a", answer("1"));
    await cache.put("b", answer("2"));
    await cache.match("a");
    await cache.put("c", answer("3"));
    expect(await cache.match("b")).toBeNull();
    expect(await cache.match("a")).not.toBeNull();
    expect(await cache.match("c")).not.toBeNull();
  });

  it("holds no more bytes than allowed, never one answer larger than that, and nothing at zero", async () => {
    const big = "x".repeat(400);
    const cache = cacheOf(10, 1_000);
    for (const key of ["a", "b", "c"]) await cache.put(key, answer(big));
    expect(await cache.match("a")).toBeNull();
    expect(await cache.match("c")).not.toBeNull();
    // Writing one key again does not count it twice.
    for (let i = 0; i < 5; i += 1) await cache.put("c", answer(big));
    expect(await cache.match("b")).not.toBeNull();
    await cache.put("huge", answer("x".repeat(2_000)));
    expect(await cache.match("huge")).toBeNull();
    expect(await cache.match("c")).not.toBeNull();
    for (const off of [cacheOf(0), cacheOf(10, 0)]) {
      await off.put("k", answer("a"));
      expect(await off.match("k")).toBeNull();
    }
  });
});
