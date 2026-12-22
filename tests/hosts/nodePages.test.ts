import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withPages } from "../../hosts/node/pages";

let root = "";
const api = (request: Request) => new Response(`api ${new URL(request.url).pathname}`);

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "euno-pages-"));
  fs.mkdirSync(path.join(root, "assets"));
  fs.writeFileSync(path.join(root, "index.html"), "<!doctype html><title>page</title>");
  fs.writeFileSync(path.join(root, "assets", "index-abc.js"), "export {};");
  fs.writeFileSync(path.join(root, ".assetsignore"), "hidden");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const get = async (address: string, webRoot = root) => withPages(webRoot, api)(new Request(`https://euno.test${address}`));

describe("Node host pages", () => {
  it.each(["/", "/sign-in", "/embed", "/admin/settings/limits"])("answers %s with the page", async (address) => {
    const response = await get(address);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("cache-control")).toBe("no-cache");
    expect(await response.text()).toContain("<title>page</title>");
  });

  it("sends a built file with its type and a long cache time", async () => {
    const response = await get("/assets/index-abc.js");
    expect(response.headers.get("content-type")).toContain("javascript");
    expect(response.headers.get("cache-control")).toContain("immutable");
    expect(await response.text()).toBe("export {};");
  });

  it("compresses text for a browser that takes it, and says the answer depends on that", async () => {
    const ask = (accept: string) => withPages(root, api)(new Request("https://euno.test/assets/index-abc.js", { headers: { "accept-encoding": accept } }));
    const packed = await ask("br, gzip;q=0.8");
    expect(packed.headers.get("content-encoding")).toBe("gzip");
    expect(packed.headers.get("vary")).toBe("Accept-Encoding");
    expect(gunzipSync(Buffer.from(await packed.arrayBuffer())).toString()).toBe("export {};");
    for (const accept of ["br", "gzip;q=0", ""]) expect((await ask(accept)).headers.get("content-encoding")).toBeNull();
  });

  it("keeps the API, missing built files and hidden files apart from the page", async () => {
    expect(await (await get("/api/health")).text()).toBe("api /api/health");
    expect((await get("/assets/gone.js")).status).toBe(404);
    expect((await get("/.assetsignore")).status).toBe(404);
    expect(await (await get("/..%2f..%2fetc/passwd")).text()).not.toContain("root:");
  });

  it("serves the API only when the pages were not built", async () => {
    expect(await (await get("/sign-in", path.join(root, "none"))).text()).toBe("api /sign-in");
    expect((await get("/api/health", path.join(root, "none"))).status).toBe(200);
  });

  it("lets only the embed page be framed by other sites", async () => {
    expect((await get("/")).headers.get("content-security-policy")).toBe("frame-ancestors 'self'");
    expect((await get("/admin")).headers.get("x-content-type-options")).toBe("nosniff");
    expect((await get("/embed?x=1")).headers.get("content-security-policy")).toBeNull();
  });

  it("does not send an unchanged page twice", async () => {
    const etag = (await get("/")).headers.get("etag") ?? "";
    expect(etag).not.toBe("");
    const again = await withPages(root, api)(new Request("https://euno.test/", { headers: { "if-none-match": etag } }));
    expect(again.status).toBe(304);
    expect(await again.text()).toBe("");
  });
});
