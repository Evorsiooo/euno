import { spawnSync } from "node:child_process";

/**
 * Cross-platform wrapper that disables optional module registration during
 * Vite bundling so `build:no-modules` verifies clean tree-shaking without
 * depending on OS-specific shell env assignment syntax.
 */
const result = spawnSync(
  process.execPath,
  ["./node_modules/vite/bin/vite.js", "build"],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      EUNO_DISABLE_MODULES: "1",
    },
  },
);

if (result.error) {
  console.error(result.error);
  process.exit(1);
}

process.exit(result.status ?? 1);
