import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readPlacement } from "../../hosts/node/storage";
import { createMediaHandler, DiskObjectStore, keyOfPath, rangeOf } from "../../platform/adapters/disk";

let root = "";
let now = 1_000_000;
let store: DiskObjectStore;
let handle: (request: Request) => Promise<Response>;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "euno-media-"));
  now = 1_000_000;
  store = new DiskObjectStore({ root, secret: "a-secret-for-links-0123456789abcdef", baseUrl: "/media" });
  handle = createMediaHandler({ store, cacheSeconds: async () => 60, preflightSeconds: async () => 600, log: () => undefined, now: () => now });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const BODY = "0123456789";
const link = async (key = "audio/a.mp3", more: { bytes?: number; once?: boolean; seconds?: number } = {}): Promise<string> =>
  (await store.presignPut({ targetId: "local", key, contentType: "audio/mpeg", maxBytes: more.bytes ?? BODY.length, expiresInSeconds: more.seconds ?? 60, ifNoneMatchStar: more.once ?? true }, now)).uploadUrl;

const call = (url: string, init?: RequestInit) => handle(new Request(new URL(url, "http://station.test"), init));
const put = (url: string, body: BodyInit = BODY, headers: Record<string, string> = {}) =>
  call(url, { method: "PUT", body, headers: { "content-type": "audio/mpeg", "if-none-match": "*", ...headers }, duplex: "half" } as RequestInit);

/** Every file under the store, uploads in progress included. */
const files = (): string[] => fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name);

describe("files on the Node host's disk", () => {
  it("refuses several instances while this disk still holds files", () => {
    const source = { INSTANCE_COUNT: "2", MEDIA_DIR: root };
    const s3 = { config: { targetId: "primary" } } as never;
    fs.rmSync(path.join(root, "objects"), { recursive: true, force: true });
    expect(() => readPlacement(source, "libsql://db.example.test", s3)).not.toThrow();
    // An empty folder, left by a start that never stored anything, is no reason to refuse.
    fs.mkdirSync(path.join(root, "objects", "audio"), { recursive: true });
    expect(() => readPlacement(source, "libsql://db.example.test", s3)).not.toThrow();
    fs.writeFileSync(path.join(root, "objects", "audio", "a.mp3"), "x");
    expect(() => readPlacement(source, "libsql://db.example.test", s3)).toThrow(/only one instance/);
  });

  it("takes a signed upload once and serves it, whole or by range, for any site", async () => {
    const url = await link();
    expect((await put(url)).status).toBe(200);
    const whole = await call("/media/audio/a.mp3");
    expect(whole.status).toBe(200);
    expect(await whole.text()).toBe(BODY);
    expect(whole.headers.get("content-type")).toBe("audio/mpeg");
    expect(whole.headers.get("content-length")).toBe("10");
    expect(whole.headers.get("cache-control")).toBe("public, max-age=60, immutable");
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
    expect(whole.headers.get("access-control-allow-origin")).toBe("*");
    expect(whole.headers.get("x-content-type-options")).toBe("nosniff");

    for (const [range, text, header] of [["bytes=2-4", "234", "bytes 2-4/10"], ["bytes=7-", "789", "bytes 7-9/10"], ["bytes=-3", "789", "bytes 7-9/10"], ["bytes=8-99", "89", "bytes 8-9/10"]] as const) {
      const part = await call("/media/audio/a.mp3", { headers: { range } });
      expect([part.status, await part.text(), part.headers.get("content-range"), part.headers.get("content-length")]).toEqual([206, text, header, String(text.length)]);
    }
    const beyond = await call("/media/audio/a.mp3", { headers: { range: "bytes=10-" } });
    expect([beyond.status, beyond.headers.get("content-range")]).toEqual([416, "bytes */10"]);

    const head = await call("/media/audio/a.mp3", { method: "HEAD" });
    expect([head.status, head.headers.get("content-length"), await head.text()]).toEqual([200, "10", ""]);
    const etag = head.headers.get("etag") ?? "";
    expect((await call("/media/audio/a.mp3", { headers: { "if-none-match": etag } })).status).toBe(304);
    // A range for another version of the file gets the whole of this one.
    expect((await call("/media/audio/a.mp3", { headers: { range: "bytes=1-2", "if-range": '"old"' } })).status).toBe(200);
  });

  it("never replaces a write-once file, and replaces one only when the link allows it", async () => {
    const first = await link();
    await put(first);
    expect((await put(first, "abcdefghij")).status).toBe(412);
    expect((await put(await link(), "abcdefghij")).status).toBe(412);
    expect(await (await call("/media/audio/a.mp3")).text()).toBe(BODY);
    expect((await put(await link("audio/a.mp3", { once: false }), "abcdefghij")).status).toBe(200);
    expect(await (await call("/media/audio/a.mp3")).text()).toBe("abcdefghij");
  });

  it("lets only one of two uploads that race for one key win", async () => {
    const url = await link();
    const statuses = await Promise.all([put(url, "aaaaaaaaaa"), put(url, "bbbbbbbbbb")]).then((all) => all.map((r) => r.status).sort());
    // The second is turned away before its body is read.
    expect(statuses).toEqual([200, 409]);
    expect(files().filter((name) => name === "a.mp3")).toHaveLength(2);
    expect(fs.readdirSync(path.join(root, "tmp"))).toEqual([]);
  });

  it("never lets two writers of one key both win, and lets the next upload in after a failed one", async () => {
    const grant = { key: "audio/b.mp3", contentType: "audio/mpeg", bytes: 10, expiresAtUtcMs: now + 1_000, once: true };
    const both = await Promise.all(["aaaaaaaaaa", "bbbbbbbbbb"].map((text) => store.write(grant, new Response(text).body)));
    expect(both.sort()).toEqual(["exists", "stored"]);
    const url = await link("audio/c.mp3");
    expect((await put(url, "short")).status).toBe(400);
    expect((await put(url)).status).toBe(200);
    expect(fs.readdirSync(path.join(root, "tmp"))).toEqual([]);
  });

  it("refuses a link that expired, was changed, or is used with other headers, and stores nothing", async () => {
    const url = await link();
    const changed = (name: string, value: string): string => {
      const next = new URL(url, "http://station.test");
      next.searchParams.set(name, value);
      return `${next.pathname}${next.search}`;
    };
    const forged = [
      changed("bytes", "11"),
      changed("type", "text/html"),
      changed("expires", String(now + 10_000_000)),
      changed("once", "0"),
      changed("signature", "AAAA"),
      url.replace("a.mp3", "b.mp3"),
      "/media/audio/a.mp3",
    ];
    for (const bad of forged) expect((await put(bad)).status).toBe(403);
    expect((await put(url, BODY, { "content-type": "text/html" })).status).toBe(403);
    expect((await put(url, BODY, { "if-none-match": '"x"' })).status).toBe(403);
    expect((await put(url, BODY, { "content-length": "11" })).status).toBe(403);
    const other = new DiskObjectStore({ root, secret: "another-secret-0123456789abcdefgh", baseUrl: "/media" });
    const theirs = await other.presignPut({ targetId: "local", key: "audio/a.mp3", contentType: "audio/mpeg", maxBytes: 10, expiresInSeconds: 60, ifNoneMatchStar: true }, now);
    expect((await put(theirs.uploadUrl)).status).toBe(403);
    now += 60_001;
    expect((await put(url)).status).toBe(403);
    expect(files()).toEqual([]);
  });

  it("enforces the exact length, however the body arrives, and leaves nothing behind", async () => {
    const url = await link();
    expect((await put(url, "123456789")).status).toBe(400);
    expect((await put(url, "12345678901")).status).toBe(400);
    const streamed = (parts: readonly string[], fail = false) =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const part of parts) controller.enqueue(new TextEncoder().encode(part));
          if (!fail) controller.close();
        },
        pull(controller) {
          if (fail) controller.error(new Error("connection lost"));
        },
      });
    expect((await put(url, streamed(["123456", "789012"]))).status).toBe(400);
    expect((await put(url, streamed(["12345"], true))).status).toBe(500);
    expect(files()).toEqual([]);
    expect((await put(url, streamed(["12345", "67890"]))).status).toBe(200);
  });

  it("names nothing outside its folder", async () => {
    fs.writeFileSync(path.join(root, "secret.txt"), "secret");
    for (const address of ["/media/..%2fsecret.txt", "/media/%2e%2e%2fsecret.txt", "/media/a/..%5c..%5csecret.txt", "/media//secret.txt", "/media/a%00b", "/media/%E0%A4%A", "/media/", "/media/../secret.txt"]) {
      expect((await call(address)).status, address).toBe(404);
    }
    expect(keyOfPath("/elsewhere/a")).toBeNull();
    for (const key of ["../secret.txt", "/etc/passwd", "a/../../secret.txt", "a\\b"]) {
      await expect(store.head(key)).rejects.toThrow("Invalid object key");
      await expect(store.delete(key)).rejects.toThrow("Invalid object key");
      await expect(link(key)).rejects.toThrow("Invalid object key");
    }
    expect(fs.existsSync(path.join(root, "secret.txt"))).toBe(true);
  });

  it("reads exact ranges, deletes, and treats a missing file as missing", async () => {
    await put(await link("img/deep/c.webp"));
    expect(await store.head("img/deep/c.webp")).toMatchObject({ bytes: 10, contentType: "audio/mpeg" });
    expect(new TextDecoder().decode(await store.readRange("img/deep/c.webp", { startByte: 3, endByte: 5 }))).toBe("345");
    expect((await store.readRange("img/deep/c.webp", { startByte: 8, endByte: 50 })).byteLength).toBe(2);
    await store.delete("img/deep/c.webp");
    await store.delete("img/deep/c.webp");
    expect(await store.head("img/deep/c.webp")).toBeNull();
    expect(await store.head("img/deep")).toBeNull();
    expect((await call("/media/img/deep/c.webp")).status).toBe(404);
    expect((await call("/media/img")).status).toBe(404);
    await expect(store.readRange("img/deep/c.webp", { startByte: 0, endByte: 1 })).rejects.toThrow();
  });

  it("answers the browser's cross-origin check and refuses other methods", async () => {
    const check = await call("/media/audio/a.mp3", { method: "OPTIONS" });
    expect([check.status, check.headers.get("access-control-allow-origin"), check.headers.get("access-control-max-age")]).toEqual([204, "*", "600"]);
    expect(check.headers.get("access-control-allow-headers")).toContain("if-none-match");
    expect((await call("/media/audio/a.mp3", { method: "DELETE" })).status).toBe(405);
    expect((await call("/media/audio/a.mp3", { method: "POST", body: "x" })).status).toBe(405);
  });

  it("clears half-finished uploads left by an earlier run", () => {
    fs.writeFileSync(path.join(root, "tmp", "left"), "x");
    new DiskObjectStore({ root, secret: "s".repeat(32), baseUrl: "/media" });
    expect(fs.readdirSync(path.join(root, "tmp"))).toEqual([]);
  });

  it("reads Range headers it understands and ignores the rest", () => {
    for (const ignored of [null, "", "bytes=-", "bytes=1-2,4-5", "bytes=5-2", "items=0-1"]) expect(rangeOf(ignored, 10)).toBeNull();
    expect(rangeOf("bytes=-0", 10)).toBe("unsatisfiable");
    expect(rangeOf("bytes=0-", 0)).toBe("unsatisfiable");
    expect(rangeOf("bytes=-50", 10)).toEqual({ start: 0, end: 9 });
  });
});
