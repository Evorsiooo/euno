import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createServerInstaller } from "../../hosts/node/install/serverInstaller";
import type { Tools } from "../../hosts/node/install/tools";
import { applyBuild } from "../../hosts/node/install/apply";
import { pending, restore } from "../../scripts/rollback.mjs";
import { openTestDatabase } from "../worker/support/services";

const made: string[] = [];
afterEach(() => {
  for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function write(root: string, files: Readonly<Record<string, string>>) {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
}
const read = (root: string, file: string) => (existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), "utf8") : null);
const folder = () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "euno-install-"));
  made.push(root);
  return root;
};

const V1 = { "core/version.ts": "1.0.0", "core/old.ts": "old", "package.json": "{}" };
const V2 = { "core/version.ts": "1.1.0", "core/new.ts": "new", "package.json": "{}" };

function setup(own: Readonly<Record<string, string>> = {}, options: { fails?: string; running?: string } = {}) {
  const root = folder();
  write(root, { ...V1, "app/custom/mine.css": "mine", "data/euno.db": "database", "dist/old.js": "old build", "node_modules/p/index.js": "old packages", ...own });
  const commands: string[] = [];
  const tools: Tools = {
    async release(_repository, version, into) {
      const files = version === "1.0.0" ? V1 : version === "1.1.0" ? V2 : null;
      if (files === null) return false;
      write(into, files);
      return true;
    },
    async npm(at, args) {
      commands.push(args.join(" "));
      if (args.join(" ").includes(options.fails ?? "nothing fails")) throw new Error("failed");
      if (args[0] === "ci") write(at, { "node_modules/p/index.js": "new packages" });
      if (args[1] === "build:node") write(at, { "dist/node/server.mjs": "new build" });
    },
  };
  const restart = vi.fn();
  const db = openTestDatabase();
  const server = (version: string, modules: ReadonlyMap<string, string>, startedAtUtcMs: number) => createServerInstaller({ root, database: db, running: { version, modules }, restart, tools, startedAtUtcMs });
  const installer = server(options.running ?? "1.0.0", new Map(), 0);
  /** The server as started again after the install. */
  const make = (version = options.running ?? "1.0.0", modules = new Map<string, string>()) => server(version, modules, Date.now() + 60_000);
  const settled = () => vi.waitFor(async () => expect(["building", "failed", "done"]).toContain((await installer.job())?.stage));
  return { root, installer, make, restart, commands, settled };
}

const update = { version: "1.1.0", repository: "euno/euno" };

describe("installing on a server that builds itself", () => {
  it("builds beside the running version, then puts it in place and restarts", async () => {
    const t = setup();
    await t.installer.startUpdate(update);
    await vi.waitFor(async () => expect([t.restart.mock.calls.length, await t.installer.job()]).toMatchObject([1, {}]));
    expect(t.commands).toEqual(["ci --include=dev --no-audit --no-fund", "run typecheck", "run build:node"]);
    expect(read(t.root, "core/version.ts")).toBe("1.1.0");
    expect(read(t.root, "core/new.ts")).toBe("new");
    expect(read(t.root, "core/old.ts")).toBeNull();
    expect(read(t.root, "app/custom/mine.css")).toBe("mine");
    expect(read(t.root, "data/euno.db")).toBe("database");
    expect(read(t.root, "dist/node/server.mjs")).toBe("new build");
    expect(read(t.root, "node_modules/p/index.js")).toBe("new packages");
    expect(pending(t.root)).toBe(true);
    // The old process is still answering: it does not know yet how it went.
    expect((await t.installer.job())?.stage).toBe("building");
    expect((await t.make("1.1.0").job())?.stage).toBe("done");
    // Not another one until this one has been seen to start.
    expect(await t.installer.startUpdate(update)).toBe("busy");
  });

  it("puts everything back at once when the switch fails half way", async () => {
    const t = setup();
    const stage = path.join(t.root, ".install", "stage");
    // No packages in the stage: the last move fails, after files and the build have been replaced.
    write(stage, { "core/version.ts": "1.1.0", "core/new.ts": "new", "dist/node/server.mjs": "new build" });
    await expect(applyBuild(t.root, stage, { write: ["core/version.ts", "core/new.ts"], remove: ["core/old.ts"] })).rejects.toThrow();
    expect([read(t.root, "core/version.ts"), read(t.root, "core/old.ts"), read(t.root, "core/new.ts")]).toEqual(["1.0.0", "old", null]);
    expect([read(t.root, "dist/old.js"), read(t.root, "node_modules/p/index.js")]).toEqual(["old build", "old packages"]);
    expect(pending(t.root)).toBe(false);
  });

  it("keeps the files when the record of an install cannot be read", () => {
    const t = setup({ ".install/rollback/record.json": '{"added":[' });
    restore(t.root);
    expect([read(t.root, "core/version.ts"), pending(t.root)]).toEqual(["1.0.0", false]);
  });

  it("says it was interrupted when the server stopped before anything was replaced", async () => {
    const t = setup();
    await t.installer.startUpdate(update);
    await vi.waitFor(() => expect(t.restart).toHaveBeenCalled());
    rmSync(path.join(t.root, ".install", "rollback"), { recursive: true });
    expect(await t.make("1.0.0").job()).toMatchObject({ stage: "failed", reason: "interrupted" });
  });

  it("can put everything back as it was, and says the new version did not start", async () => {
    const t = setup();
    await t.installer.startUpdate(update);
    await vi.waitFor(async () => expect([t.restart.mock.calls.length, await t.installer.job()]).toMatchObject([1, {}]));
    restore(t.root);
    expect(read(t.root, "core/version.ts")).toBe("1.0.0");
    expect(read(t.root, "core/old.ts")).toBe("old");
    expect(read(t.root, "core/new.ts")).toBeNull();
    expect(read(t.root, "dist/old.js")).toBe("old build");
    expect(read(t.root, "node_modules/p/index.js")).toBe("old packages");
    expect(await t.make().job()).toMatchObject({ stage: "failed", reason: "not_started" });
  });

  it.each(["ci", "typecheck", "build:node"])("changes nothing when %s fails", async (step) => {
    const t = setup({}, { fails: step });
    await t.installer.startUpdate(update);
    await t.settled();
    await vi.waitFor(async () => expect((await t.installer.job())?.stage).toBe("failed"));
    expect(read(t.root, "core/version.ts")).toBe("1.0.0");
    expect(read(t.root, "dist/old.js")).toBe("old build");
    expect(t.restart).not.toHaveBeenCalled();
    expect(existsSync(path.join(t.root, ".install", "stage"))).toBe(false);
  });

  it("stops on files both changed, and when there is no release to compare with", async () => {
    const clash = setup({ "core/version.ts": "my edit" });
    await clash.installer.startUpdate(update);
    await vi.waitFor(async () => expect(await clash.installer.job()).toMatchObject({ reason: "clash", files: ["core/version.ts"] }));
    const none = setup({}, { running: "0.9.0" });
    await none.installer.startUpdate(update);
    await vi.waitFor(async () => expect(await none.installer.job()).toMatchObject({ reason: "no_base" }));
  });

  it("adds a module, replacing its folder", async () => {
    const t = setup({ "modules/clock/stale.ts": "stale" });
    await t.installer.startModule({ id: "clock", version: null, files: [{ path: "manifest.ts", content: Buffer.from("m").toString("base64") }] });
    await vi.waitFor(async () => expect([t.restart.mock.calls.length, await t.installer.job()]).toMatchObject([1, {}]));
    expect(read(t.root, "modules/clock/manifest.ts")).toBe("m");
    expect(read(t.root, "modules/clock/stale.ts")).toBeNull();
    expect((await t.make("1.0.0", new Map([["clock", "1"]])).job())?.stage).toBe("done");
  });
});

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = net.createServer().listen(0, () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });

/** Stand-ins for the built server, run by the real supervisor. */
const SERVES = `import { createServer } from "node:http";
createServer((q, r) => r.end("ok")).listen(Number(process.env.PORT));`;
const INSTALLS_ONCE = `${SERVES}
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
setTimeout(() => {
  mkdirSync(".install/rollback", { recursive: true });
  renameSync("dist", ".install/rollback/dist");
  renameSync(".install/next", "dist");
  writeFileSync(".install/rollback/record.json", JSON.stringify({ added: [], saved: [] }));
  process.exit(75);
}, 200);`;

describe("scripts/serve.mjs", () => {
  async function supervise(next: string) {
    const root = folder();
    cpSync("scripts/serve.mjs", path.join(root, "scripts/serve.mjs"));
    cpSync("scripts/rollback.mjs", path.join(root, "scripts/rollback.mjs"));
    write(root, { "dist/node/server.mjs": INSTALLS_ONCE, ".install/next/node/server.mjs": next });
    const port = await freePort();
    const child = spawn(process.execPath, ["scripts/serve.mjs"], { cwd: root, env: { ...process.env, PORT: String(port), EUNO_START_SECONDS: "10" }, stdio: "ignore" });
    return { root, child };
  }

  it("starts the new version after an install and keeps it", async () => {
    const t = await supervise(`${SERVES}\n// new`);
    try {
      await vi.waitFor(() => expect(existsSync(path.join(t.root, ".install/rollback"))).toBe(false) ?? expect(read(t.root, "dist/node/server.mjs")).toContain("// new"), { timeout: 15_000, interval: 100 });
    } finally {
      t.child.kill("SIGTERM");
    }
  }, 30_000);

  it("puts the old version back when the new one stops at start", async () => {
    const t = await supervise("process.exit(1);");
    try {
      await vi.waitFor(() => expect(existsSync(path.join(t.root, ".install/rolled-back"))).toBe(true), { timeout: 15_000, interval: 100 });
      expect(read(t.root, "dist/node/server.mjs")).toContain("renameSync");
    } finally {
      t.child.kill("SIGTERM");
    }
  }, 30_000);
});
