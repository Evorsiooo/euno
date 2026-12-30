import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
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

const PLAYWRIGHT = "./node_modules/@playwright/test/cli.js";

/**
 * `--deal=i/n` runs the i-th of n hands of tests, dealt one at a time like cards. Playwright's own `--shard` cuts the
 * list into n blocks, which puts all the slow screen-by-screen checks on one machine and leaves the others waiting.
 */
function dealt(args, env) {
  const flag = args.find((arg) => arg.startsWith("--deal="));
  if (flag === undefined) return args;
  const [hand, hands] = flag.slice("--deal=".length).split("/").map(Number);
  if (!(Number.isInteger(hand) && Number.isInteger(hands) && hand >= 1 && hand <= hands)) throw new Error(`Bad ${flag}`);
  const rest = args.filter((arg) => arg !== flag);
  const listed = spawnSync(process.execPath, [PLAYWRIGHT, "test", ...rest, "--list", "--reporter=list"], { env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const tests = (listed.stdout ?? "").split("\n").filter((line) => line.startsWith("  ")).map((line) => line.trim());
  const total = /Total: (\d+) tests? in/.exec(listed.stdout ?? "");
  // Every listed test must be in exactly one hand, so a change of Playwright's listing fails here, not silently.
  if (listed.status !== 0 || total === null || Number(total[1]) !== tests.length) throw new Error(`Could not list the tests.\n${listed.stdout}${listed.stderr}`);
  const mine = tests.filter((_, index) => index % hands === hand - 1);
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), "euno-e2e-")), "tests.txt");
  writeFileSync(file, `${mine.join("\n")}\n`);
  // Playwright drops a line it cannot match (a title holding "›", say) without a word, so ask it what it will run.
  const picked = spawnSync(process.execPath, [PLAYWRIGHT, "test", ...rest, `--test-list=${file}`, "--list", "--reporter=list"], { env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const found = (picked.stdout ?? "").split("\n").filter((line) => line.startsWith("  ")).map((line) => line.trim());
  if (picked.status !== 0 || found.join("\n") !== mine.join("\n")) throw new Error(`Playwright would not run exactly this hand's tests.\n${picked.stdout}${picked.stderr}`);
  console.log(`Hand ${hand} of ${hands}: ${mine.length} of ${tests.length} tests.`);
  return [...rest, `--test-list=${file}`];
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
      [PLAYWRIGHT, "test", ...dealt(process.argv.slice(2), env)],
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
