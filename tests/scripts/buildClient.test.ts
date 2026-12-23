import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const out = fs.mkdtempSync(path.join(os.tmpdir(), "euno-sdk-"));
const tool = (name: string) => path.resolve("node_modules", name);
const run = (script: string, args: readonly string[]) => execFileSync(process.execPath, [script, ...args], { stdio: "pipe", encoding: "utf8" });

afterAll(() => fs.rmSync(out, { recursive: true, force: true }));

describe("build:client", () => {
  it("puts declarations beside the built files, enough for a TypeScript website on its own", { timeout: 120_000 }, () => {
    run(tool("vite/bin/vite.js"), ["build", "--config", "vite.client.config.ts", "--outDir", out, "--emptyOutDir", "--logLevel", "warn"]);
    const consumer = path.join(out, "consumer.ts");
    fs.writeFileSync(
      consumer,
      `import { createEunoClient } from "./index.js";
import * as player from "./player.js";
export const client = createEunoClient({ baseUrl: "https://station.example" });
export const played: keyof typeof player | null = null;
// @ts-expect-error The option is typed, so a wrong one is refused.
createEunoClient({ baseUrl: 1 });
`,
    );
    const options = ["--noEmit", "--strict", "--target", "es2022", "--module", "esnext", "--moduleResolution", "bundler", "--lib", "es2023,dom,dom.iterable", "--typeRoots", path.join(out, "none")];
    expect(() => run(tool("typescript/bin/tsc"), [...options, consumer])).not.toThrow();
    expect(fs.existsSync(path.join(out, "types/worker"))).toBe(false);
  });
});
