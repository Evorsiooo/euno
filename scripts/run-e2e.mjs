import { spawn, spawnSync } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const address = srv.address();
      if (address === null || typeof address === "string") {
        srv.close(() => reject(new Error("Failed to resolve ephemeral port")));
        return;
      }
      const { port } = address;
      srv.close(() => resolve(port));
    });
  });
}

function buildCleanEnv(port) {
  const env = {
    ...process.env,
    XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME ?? path.resolve(".wrangler/xdg"),
    NO_PROXY: "127.0.0.1,localhost",
    EUNO_E2E_MANAGED_SERVER: "1",
    EUNO_E2E_PORT: String(port),
  };
  delete env.HTTP_PROXY;
  delete env.HTTPS_PROXY;
  delete env.http_proxy;
  delete env.https_proxy;
  return env;
}

async function waitForServer(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { headers: { connection: "close" } });
      await response.arrayBuffer();
      if (response.ok) {
        return;
      }
    } catch {
      // Server still booting; retry briefly.
    }
    await delay(250);
  }
  throw new Error(`Timed out waiting for E2E server at ${url}`);
}

function terminateProcessTree(serverProc) {
  const pid = serverProc.pid;
  try {
    serverProc.kill("SIGKILL");
  } catch {
    // Ignore if already exited.
  }
  if (pid !== undefined && process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
      stdio: "ignore",
      timeout: 3_000,
    });
  }
}

async function main() {
  const port = await findFreePort();
  const env = buildCleanEnv(port);
  const healthUrl = `http://127.0.0.1:${port}/api/health`;

  const server = spawn(
    process.execPath,
    ["./node_modules/vite/bin/vite.js", "--port", String(port), "--host", "127.0.0.1", "--strictPort"],
    {
      env,
      stdio: "ignore",
      detached: true,
    },
  );
  server.unref();

  let exitCode = 1;
  try {
    await waitForServer(healthUrl, 30_000);
    const playwrightResult = spawnSync(
      process.execPath,
      ["./node_modules/@playwright/test/cli.js", "test", ...process.argv.slice(2)],
      {
        env,
        stdio: "inherit",
      },
    );
    exitCode = playwrightResult.status ?? 1;
  } finally {
    terminateProcessTree(server);
  }

  process.exit(exitCode);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
