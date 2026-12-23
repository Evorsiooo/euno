/**
 * `npm run build:client`: the headless client (`@euno/client`) as plain browser files for another website, in
 * `dist/sdk/`. `index.js` reads the station; `player.js` plays it (with the voice providers' libraries as separate
 * files, fetched only when a live show needs one). The TypeScript declarations go beside them.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "packages/client/src");

/** `index.d.ts` and `player.d.ts` beside the built files, pointing into the tree the compiler writes under `types/`. */
function declarations(): Plugin {
  const root = path.dirname(fileURLToPath(import.meta.url));
  const compiler = path.join(root, "node_modules/typescript/bin/tsc");
  let out = "";
  return {
    name: "euno-client-declarations",
    configResolved(config) {
      out = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      execFileSync(process.execPath, [compiler, "-p", path.join(root, "tsconfig.client.json"), "--outDir", path.join(out, "types")], { stdio: "inherit" });
      for (const entry of ["index", "player"]) writeFileSync(path.join(out, `${entry}.d.ts`), `export * from "./types/packages/client/src/${entry}";\n`);
    },
  };
}

export default defineConfig({
  plugins: [declarations()],
  publicDir: false,
  build: {
    outDir: "dist/sdk",
    lib: { entry: { index: path.join(src, "index.ts"), player: path.join(src, "player.ts") }, formats: ["es"] },
  },
});
