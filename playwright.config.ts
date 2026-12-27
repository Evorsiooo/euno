import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Ensure local browser traffic to 127.0.0.1 never detours through host proxy env vars.
delete process.env.HTTP_PROXY;
delete process.env.HTTPS_PROXY;
delete process.env.http_proxy;
delete process.env.https_proxy;
process.env.NO_PROXY = "127.0.0.1,localhost";

const port = process.env.EUNO_E2E_PORT ?? "4173";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  retries: 0,
  // CI machines have four cores and the tests mostly wait on the page, so three at a time, not Playwright's half.
  workers: process.env.CI ? 3 : undefined,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "on-first-retry",
  },
  webServer:
    process.env.EUNO_E2E_MANAGED_SERVER === "1"
      ? undefined
      : {
          command: `node ./node_modules/vite/bin/vite.js --port ${port} --host 127.0.0.1 --strictPort`,
          url: `http://127.0.0.1:${port}/api/health`,
          reuseExistingServer: !process.env.CI,
          timeout: 60_000,
          env: {
            ...process.env,
            XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME ?? path.resolve(".wrangler/xdg"),
          },
        },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
    },
  ],
});
