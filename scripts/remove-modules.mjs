/**
 * Takes every optional module out of a checkout, keeping only `_template`, so CI can prove the base app
 * passes its own checks without them (ADR 0005). It changes files: run it in CI or in a throwaway copy.
 *
 * A test goes with a module when it imports that module or calls its routes. Every other test must pass unchanged.
 */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

if (process.env.CI !== "true" && !process.argv.includes("--yes")) {
  console.error("This deletes the optional modules. Run it in a throwaway copy, with --yes.");
  process.exit(1);
}

const removed = readdirSync("modules", { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name !== "_template")
  .map((entry) => entry.name);
// Its folder in an import, or its routes under `/api/modules/<name>/`.
const named = `(${removed.join("|")})`;
const usesOne = new RegExp(`(from |import\\()["'][^"']*modules/${named}[/"']|/api/modules/${named}[/"'?\`]`);

for (const folder of ["tests", "e2e"]) {
  for (const name of readdirSync(folder, { recursive: true })) {
    const file = path.join(folder, String(name));
    if (!/\.tsx?$/.test(file) || !existsSync(file)) continue;
    if (usesOne.test(readFileSync(file, "utf8"))) {
      rmSync(file);
      console.log(`removed ${file}`);
    }
  }
}
for (const name of removed) rmSync(path.join("modules", name), { recursive: true });
// The checks that walk every screen stay; only the modules' part of their stand-in goes.
writeFileSync(
  "e2e/stationModules.ts",
  `import type { Screen } from "./stationMock";

export const moduleAnswers: (get: (url: string, body: unknown) => Promise<unknown>) => Promise<void> = async () => {};
export const MODULE_SCREENS: readonly Screen[] = [];
export const MODULES_PAGE_SHOWS = "No modules yet";
export const MODULE_ONLY_PATHS: readonly string[] = ["/admin/listeners", "/connect-ai"];
`,
);

for (const [file, type, list] of [
  ["modules/server.ts", "ServerModule", "SERVER_MODULES"],
  ["modules/client.ts", "ClientModule", "CLIENT_MODULES"],
]) {
  const from = type === "ServerModule" ? "./serverTypes" : "./clientTypes";
  writeFileSync(file, `import type { ${type} } from "${from}";\n\nexport const ${list}: readonly ${type}[] = [];\n`);
}
console.log(`removed ${removed.length} modules`);
