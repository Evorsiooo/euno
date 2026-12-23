/**
 * `npm run build:client`: the headless client (`@euno/client`) as plain browser files for another website, in
 * `dist/sdk/`. `index.js` reads the station; `player.js` plays it (with the voice providers' libraries as separate
 * files, fetched only when a live show needs one).
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "packages/client/src");

export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist/sdk",
    lib: { entry: { index: path.join(src, "index.ts"), player: path.join(src, "player.ts") }, formats: ["es"] },
  },
});
