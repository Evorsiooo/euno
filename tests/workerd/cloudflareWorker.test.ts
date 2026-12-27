import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { build, type Plugin } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestHarness } from "wrangler";
import { moduleList } from "../../scripts/module-list.mjs";

/**
 * The Cloudflare host in the real Workers runtime, with its local database, storage and Durable
 * Object. No account is used. The other tests run the same code on Node, which cannot catch what
 * only the Workers runtime refuses.
 */
const assets = mkdtempSync(path.join(tmpdir(), "euno-assets-"));
writeFileSync(path.join(assets, "index.html"), "<!doctype html><title>test page</title>");

// GitHub, stood in for by this machine: it refuses every key, which ends an install at its first step.
const github = createServer((_request, response) => void response.writeHead(401).end("{}"));
await new Promise<void>((listening) => github.listen(0, "127.0.0.1", listening));
const standIn: Plugin = {
  name: "github-stand-in",
  setup(build) {
    build.onLoad({ filter: /GitHubSourceHost\.ts$/ }, async ({ path: file }) => ({
      contents: (await readFile(file, "utf8")).replace("https://api.github.com/", `http://127.0.0.1:${(github.address() as AddressInfo).port}/`),
      loader: "ts",
    }));
  },
};

// Wrangler bundles with esbuild, which cannot find the module folders by itself, so bundle that step first.
const bundled = path.join(assets, "..", `${path.basename(assets)}-worker.mjs`);
await build({ entryPoints: ["hosts/cloudflare/worker.ts"], outfile: bundled, bundle: true, format: "esm", target: "es2022", external: ["cloudflare:*", "node:*"], conditions: ["workerd", "worker"], plugins: [standIn, moduleList] });

const server = createTestHarness({
  workers: [
    {
      config: {
        name: "euno-workerd-test",
        main: bundled,
        compatibility_date: "2026-11-23",
        compatibility_flags: ["nodejs_compat"],
        vars: {
          SETUP_CODE: "a setup code",
          // An older install's storage settings: copied to the Storage page on the first start.
          R2_PUBLIC_URL: "https://files.example.test",
          R2_ACCOUNT_ID: "0123456789abcdef",
          R2_BUCKET_NAME: "media",
          R2_ACCESS_KEY_ID: "key",
          R2_SECRET_ACCESS_KEY: "secret",
        },
        define: { __EUNO_MODULES_ENABLED__: "true" },
        assets: { directory: assets, binding: "ASSETS", run_worker_first: ["/api/*"] },
        d1_databases: [{ binding: "DB", database_name: "euno-test", database_id: "00000000-0000-0000-0000-000000000000" }],
        durable_objects: { bindings: [{ name: "COORDINATOR", class_name: "ChannelCoordinator" }] },
        migrations: [{ tag: "v1", new_sqlite_classes: ["ChannelCoordinator"] }],
      },
    },
  ],
});

beforeAll(async () => {
  await server.listen();
}, 120_000);

afterAll(async () => {
  await server.close();
  github.close();
  rmSync(assets, { recursive: true, force: true });
  rmSync(bundled, { force: true });
});

describe("Cloudflare host in workerd", () => {
  it("builds its own tables on the first request and answers", async () => {
    const response = await server.fetch("/api/station-settings");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true });
  }, 60_000);

  it("limits a route through the Durable Object and answers the clock", async () => {
    const response = await server.fetch("/api/clock");
    expect(response.status).toBe(200);
  });

  it("copies the storage from older host settings, and shows its bytes among the usage sources", async () => {
    const setup = await server.fetch("/api/auth/setup", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({ setupCode: "a setup code", username: "admin", password: "a long enough password" }),
    });
    const cookie = (setup.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const response = await server.fetch("/api/admin/usage", { headers: { cookie } });
    expect(response.status).toBe(200);
    const { overview } = (await response.json()) as { overview: { rows: { source: { provider: string; metric: string; window: string }; decision: { used: number } }[] } };
    expect(overview.rows.filter((row) => row.source.metric === "storage.bytes").map((row) => [row.source.provider, row.source.window, row.decision.used])).toEqual([["r2-primary", "current", 0]]);
  }, 60_000);

  it("moves an install on by itself, with no page asking for the next step", async () => {
    const post = (route: string, body: object, cookie = "") =>
      server.fetch(route, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost", cookie }, body: JSON.stringify(body) });
    const password = "a long enough password";
    const cookie = ((await post("/api/auth/sign-in", { username: "admin", password })).headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const saved = await post("/api/admin/connections/save", { currentPassword: password, id: "stationRepository", values: { EUNO_STATION_REPOSITORY: "me/radio", EUNO_STATION_KEY: "a-key" } }, cookie);
    expect(saved.status).toBe(200);
    const manifest = Buffer.from('export default { id: "clock", version: "1" };').toString("base64");
    const started = await post("/api/admin/install/module", { currentPassword: password, folder: "clock", files: [{ path: "manifest.ts", content: manifest }] }, cookie);
    expect(await started.json()).toMatchObject({ job: { stage: "preparing" } });
    // Only reads from here on: the alarm has to do the step.
    await expect
      .poll(async () => ((await (await server.fetch("/api/admin/install", { headers: { cookie } })).json()) as { job: { stage: string; reason: string | null } }).job, { timeout: 30_000, interval: 1_000 })
      .toMatchObject({ stage: "failed", reason: "refused" });
  }, 60_000);

  it("refuses a sign-in that does not exist without saying why", async () => {
    const response = await server.fetch("/api/auth/sign-in", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({ username: "nobody", password: "not-the-password" }),
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
  });
});
