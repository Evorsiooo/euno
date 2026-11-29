import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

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
  let doneAtMs = null;

  try {
    while (!exited) {
      await delay(250);
      const current = readFileSync(logPath, "utf8");
      if (current.length > printedLen) {
        process.stdout.write(current.slice(printedLen));
        printedLen = current.length;
      }
      if (
        doneAtMs === null &&
        (current.includes("Final mutation score of") ||
          current.includes("There were failed tests in the initial test run") ||
          current.includes("Unexpected error occurred while running Stryker"))
      ) {
        doneAtMs = Date.now();
      }
      if (doneAtMs !== null && Date.now() - doneAtMs >= 1_000) {
        const passed =
          current.includes("is greater than or equal to break threshold") &&
          !current.includes("ERROR MutationTestReportHelper") &&
          !current.includes("There were failed tests in the initial test run") &&
          !current.includes("Unexpected error occurred while running Stryker");
        return { code: passed ? 0 : 1, output: current };
      }
    }

    const finalOutput = readFileSync(logPath, "utf8");
    if (finalOutput.length > printedLen) {
      process.stdout.write(finalOutput.slice(printedLen));
    }
    return { code: exitCode ?? 1, output: finalOutput };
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
