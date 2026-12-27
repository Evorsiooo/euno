/**
 * `npm run serve`: runs the server and lets Admin install updates and modules on it. It restarts the server after an
 * install, and puts the old version back if the new one does not start.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { confirm, pending, restore } from "./rollback.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** The server asks to be started again with this exit code. */
const RESTART = 75;
/** How long a new version may take to answer before the old one is put back. */
const START_SECONDS = Number(process.env.EUNO_START_SECONDS) || 120;
const health = `http://127.0.0.1:${process.env.PORT?.trim() || 8080}/api/health`;

let child = null;
let stopping = false;

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    stopping = true;
    child?.kill(signal);
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until the new version answers. False when it stops or stays silent. */
async function started(running) {
  const until = Date.now() + START_SECONDS * 1_000;
  while (Date.now() < until && running.exitCode === null && running.signalCode === null) {
    const answer = await fetch(health, { signal: AbortSignal.timeout(2_000) }).catch(() => null);
    if (answer?.ok) return true;
    await sleep(1_000);
  }
  return false;
}

async function run() {
  // Stopped half way through an install last time: go back first.
  if (pending(root)) restore(root);
  let checking = false;
  for (;;) {
    child = spawn(process.execPath, [path.join(root, "dist/node/server.mjs")], { cwd: root, stdio: "inherit", env: { ...process.env, EUNO_ROOT: root } });
    const running = child;
    const ended = new Promise((resolve) => running.once("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0))));
    if (checking) {
      if (await started(running)) confirm(root);
      else if (!stopping) {
        console.error("euno: the new version did not start; putting the old one back");
        running.kill("SIGKILL");
        await ended;
        restore(root);
        checking = false;
        continue;
      }
      checking = false;
    }
    const code = await ended;
    if (stopping || code !== RESTART) process.exit(code);
    checking = pending(root);
  }
}

await run();
