import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

/** How long a finished run may take to exit (writing reports, stopping workers). */
const HANG_MS = 120_000;

function terminateProcessTree(pid) {
  if (pid === undefined) {
    return;
  }
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(pid), "/T", "/F"], {
      stdio: "ignore",
      detached: true,
    }).unref();
    return;
  }
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    // Process already exited.
  }
}

async function runStrykerOnce() {
  const logPath = path.join(os.tmpdir(), `euno-stryker-${process.pid}-${Date.now()}.log`);
  const logFd = openSync(logPath, "w");

  // Redirect child stdio to a file in OS temp dir so Windows grandchild handles
  // cannot keep the parent shell's stdout/stderr pipes open after Stryker finishes.
  const child = spawn(
    process.execPath,
    [
      "./node_modules/@stryker-mutator/core/bin/stryker.js",
      "run",
      "--cleanTempDir",
      "false",
      "--allowConsoleColors",
      "false",
    ],
    {
      stdio: ["ignore", logFd, logFd],
      detached: true,
    },
  );
  child.unref();

  let exited = false;
  let exitCode = null;
  child.on("exit", (code) => {
    exited = true;
    exitCode = code;
  });

  let printedLen = 0;
  const print = () => {
    const current = readFileSync(logPath, "utf8");
    process.stdout.write(current.slice(printedLen));
    printedLen = current.length;
    return current;
  };
  let doneAtMs = null;

  try {
    // Stryker's exit status decides: it is not zero when the score is under the break threshold or the run failed.
    // The log is only read to show progress and to notice a run that has finished but does not exit.
    while (!exited) {
      await delay(250);
      const current = print();
      if (doneAtMs === null && /Final mutation score|failed tests in the initial test run|Unexpected error occurred/.test(current)) doneAtMs = Date.now();
      if (doneAtMs !== null && Date.now() - doneAtMs >= HANG_MS) {
        process.stdout.write("\n[run-mutation] Stryker finished but did not exit; no exit status, so this is a failure\n");
        return { code: 1, output: current };
      }
    }
    const output = print();
    return { code: exitCode ?? 1, output };
  } finally {
    terminateProcessTree(child.pid);
    closeSync(logFd);
    try {
      rmSync(logPath, { force: true });
    } catch {
      // Ignore temp log cleanup errors.
    }
  }
}

async function main() {
  let lastCode = 1;
  try {
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      rmSync(".stryker-tmp", { recursive: true, force: true });
      await delay(150);
      const result = await runStrykerOnce();
      lastCode = result.code;

      const transientWinMkdirError =
        result.code !== 0 &&
        result.output.includes("EPERM: operation not permitted, mkdir") &&
        attempt < 4;

      if (!transientWinMkdirError) {
        break;
      }
    }
  } finally {
    try {
      rmSync(".stryker-tmp", { recursive: true, force: true });
    } catch {
      // Best-effort cleanup on Windows if an OS handle releases asynchronously.
    }
  }

  process.stdout.write(`\n[run-mutation] exiting with code ${lastCode}\n`);
  process.exit(lastCode);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
