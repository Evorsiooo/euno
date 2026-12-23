import { defineConfig } from "vitest/config";

/** Tests that start the real Workers runtime (`npm run test:workerd`). */
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/workerd/**/*.test.ts"],
  },
});
