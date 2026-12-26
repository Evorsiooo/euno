/**
 * Installs on a server that runs itself from its source folder (`npm run serve`), with no GitHub account or key: build
 * the new version beside the running one, switch only when it builds, and restart. `scripts/serve.mjs` puts the old
 * version back if the new one does not start.
 */
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { FINISHED, newJob, type InstallJob, type InstallReason } from "../../../core/install/job";
import { mergeConfigFile } from "../../../core/install/mergeConfig";
import type { CheckedModule } from "../../../core/install/moduleFiles";
import { planUpdate } from "../../../core/install/plan";
import type { Database } from "../../../platform/contracts";
import type { Installer, RunningBuild } from "../../../core/install/installer";
import { createJobStore } from "../../../worker/install/jobStore";
import { pending } from "../../../scripts/rollback.mjs";
import { applyBuild, type Changes } from "./apply";
import { copySource, fingerprints } from "./files";
import { serverTools, type Tools } from "./tools";

export interface ServerInstallerOptions {
  /** The server's source folder. */
  readonly root: string;
  readonly database: Database;
  readonly running: RunningBuild;
  /** Stops this process so that the new build is started. */
  readonly restart: () => void;
  readonly tools?: Tools;
  readonly now?: () => number;
  /** When this process started. Only a process started after an install can say how it went. */
  readonly startedAtUtcMs?: number;
}

/** An install that stopped for a reason the screen has words for. */
class Stop extends Error {
  constructor(
    readonly reason: InstallReason,
    readonly files: readonly string[] = [],
  ) {
    super(reason);
  }
}

/** Folders with an install running in this process: the app is rebuilt when settings change, the install is not. */
const working = new Set<string>();

export function createServerInstaller(options: ServerInstallerOptions): Installer {
  const { root, running } = options;
  const tools = options.tools ?? serverTools;
  const now = options.now ?? Date.now;
  const startedAt = options.startedAtUtcMs ?? Date.now() - process.uptime() * 1_000;
  const store = createJobStore<null>(options.database, now);
  const stage = path.join(root, ".install", "stage");
  const rolledBack = path.join(root, ".install", "rolled-back");

  async function save(change: Partial<InstallJob>): Promise<void> {
    const held = await store.read();
    if (held === null) throw new Stop("interrupted");
    await store.write({ ...held.value, job: { ...held.value.job, ...change, changedAtUtcMs: now() } }, held.revision);
  }

  async function moduleChanges(module: CheckedModule): Promise<Changes> {
    const folder = `modules/${module.id}/`;
    const before = [...(await fingerprints(root)).keys()].filter((file) => file.startsWith(folder));
    await rm(path.join(stage, folder), { recursive: true, force: true });
    for (const file of module.files) {
      const at = path.join(stage, folder, file.path);
      await mkdir(path.dirname(at), { recursive: true });
      await writeFile(at, Buffer.from(file.content, "base64"));
    }
    const write = module.files.map((file) => folder + file.path);
    return { write, remove: before.filter((file) => !write.includes(file)) };
  }

  /** Lays the new release over the staged copy, keeping what the owner changed. */
  async function releaseChanges(repository: string, version: string): Promise<Changes> {
    const base = path.join(root, ".install", "base");
    const next = path.join(root, ".install", "next");
    await Promise.all([rm(base, { recursive: true, force: true }), rm(next, { recursive: true, force: true })]);
    if (!(await tools.release(repository, running.version, base)) || !(await tools.release(repository, version, next))) throw new Stop("no_base");
    const plan = planUpdate(await fingerprints(base), await fingerprints(next), await fingerprints(root));
    const clashes = [...plan.clashes];
    for (const file of plan.merge) {
      const [was, mine, theirs] = await Promise.all([base, root, next].map((folder) => readFile(path.join(folder, file), "utf8")));
      const merged = mergeConfigFile(was!, mine!, theirs!);
      if (merged === null) clashes.push(file);
      else await writeFile(path.join(stage, file), merged);
    }
    if (clashes.length > 0) throw new Stop("clash", clashes.slice(0, 50));
    for (const file of plan.write) {
      await mkdir(path.dirname(path.join(stage, file)), { recursive: true });
      await copyFile(path.join(next, file), path.join(stage, file));
    }
    for (const file of plan.remove) await rm(path.join(stage, file), { force: true });
    await Promise.all([rm(base, { recursive: true, force: true }), rm(next, { recursive: true, force: true })]);
    return { write: [...plan.write, ...plan.merge], remove: plan.remove };
  }

  async function install(prepare: () => Promise<Changes>): Promise<void> {
    await rm(stage, { recursive: true, force: true });
    await copySource(root, stage);
    const changes = await prepare();
    await save({ stage: "installing" });
    await tools.npm(stage, ["ci", "--include=dev", "--no-audit", "--no-fund"]);
    await save({ stage: "checking" });
    await tools.npm(stage, ["run", "typecheck"]).then(() => tools.npm(stage, ["run", "build:node"])).catch(() => Promise.reject(new Stop("check_failed")));
    await save({ stage: "building" });
    await rm(rolledBack, { force: true });
    await applyBuild(root, stage, changes);
    await rm(stage, { recursive: true, force: true });
    options.restart();
  }

  async function begin(job: InstallJob, prepare: () => Promise<Changes>): Promise<InstallJob | "busy"> {
    // Not while the last one is still waiting to be seen to start.
    if (working.has(root) || pending(root) || !(await store.start(job, null))) return "busy";
    working.add(root);
    void install(prepare)
      .catch(async (error: unknown) => {
        console.error("euno: install failed:", error instanceof Error ? error.message : "unknown error");
        const stop = error instanceof Stop ? error : new Stop("unavailable");
        await rm(stage, { recursive: true, force: true });
        await save({ stage: "failed", reason: stop.reason, files: stop.files });
      })
      .catch(() => console.error("euno: install failed, and that could not be saved"))
      .finally(() => working.delete(root));
    return job;
  }

  /** What became of it: the running build is looked at, and the supervisor says when it went back. */
  function seen(job: InstallJob): InstallJob {
    if (job.stage === "building") {
      if (existsSync(rolledBack)) return { ...job, stage: "failed", reason: "not_started" };
      // The old process is still the one answering until it stops: it cannot tell yet.
      if (startedAt <= job.changedAtUtcMs) return job;
      const version = running.modules.get(job.target);
      const live = job.kind === "update" ? running.version === job.target : version !== undefined && (job.targetVersion === null || version === job.targetVersion);
      if (live) return { ...job, stage: "done" };
      // Started again without the new version and with nothing left to undo: it stopped before anything was replaced.
      return pending(root) || working.has(root) ? job : { ...job, stage: "failed", reason: "interrupted" };
    }
    // Unfinished with nobody working on it: the server stopped part way, and nothing was changed.
    return FINISHED.has(job.stage) || working.has(root) ? job : { ...job, stage: "failed", reason: "interrupted" };
  }

  const current = async (): Promise<InstallJob | null> => {
    const held = await store.read();
    return held === null ? null : seen(held.value.job);
  };

  return {
    kind: "server",
    check: () => Promise.resolve("ok"),
    job: current,
    step: current,
    startUpdate: ({ version, repository }) => begin(newJob("update", version, null, now()), () => releaseChanges(repository, version)),
    startModule: (module) => begin(newJob("module", module.id, module.version, now()), () => moduleChanges(module)),
    async cancel() {
      // A running build cannot be stopped half way; only a finished one is cleared.
      if (!working.has(root)) await store.clear();
    },
  };
}
