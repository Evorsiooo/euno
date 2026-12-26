import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

/**
 * `modules/server.ts` finds the modules with Vite's `import.meta.glob`, which esbuild does not have, so this
 * for a build without Vite writes the same list of folders out as imports.
 */
export const moduleList = {
  name: "euno-modules",
  setup(b) {
    b.onLoad({ filter: /[\\/]modules[\\/]server\.ts$/ }, () => {
      const folders = readdirSync("modules", { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name !== "_template" && existsSync(path.join("modules", entry.name, "server", "index.ts")))
        .map((entry) => entry.name)
        .sort();
      const contents = [
        'import { inNeedOrder } from "./order";',
        'import { checkModules } from "./registry";',
        ...folders.map((name, i) => `import m${i} from "./${name}/server/index";`),
        `export const SERVER_MODULES = checkModules(inNeedOrder({ ${folders.map((name, i) => `"${name}": m${i}`).join(", ")} }));`,
      ].join("\n");
      return { contents, loader: "ts", resolveDir: path.resolve("modules") };
    });
  },
};
