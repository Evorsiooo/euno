import { build } from "esbuild";

/**
 * Bundles the Node host (`hosts/node/server.ts`) into one file, `dist/node/server.mjs`, so the
 * container needs no TypeScript at run time. The libSQL client loads native code, so it stays
 * a normal install (`external`) instead of being bundled.
 */
await build({
  entryPoints: ["hosts/node/server.ts"],
  outfile: "dist/node/server.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: ["@libsql/client"],
  define: { __EUNO_MODULES_ENABLED__: "true" },
  logLevel: "info",
});
