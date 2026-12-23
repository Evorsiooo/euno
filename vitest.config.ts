import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  define: {
    __EUNO_MODULES_ENABLED__: JSON.stringify(process.env.EUNO_DISABLE_MODULES !== "1"),
  },
  resolve: {
    alias: {
      "@euno/client": path.resolve(rootDir, "packages/client/src/index.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // These start the Workers runtime: `npm run test:workerd`.
    exclude: ["tests/workerd/**"],
  },
});
