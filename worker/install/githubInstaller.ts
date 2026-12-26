/**
 * Installs through the station's own repository: open a change, let its checks run, merge it only when they pass; the
 * host then builds what was merged. Each step is small enough for one request on a free plan.
 */
import { FINISHED, newJob, type InstallJob, type InstallReason } from "../../core/install/job";
import type { CheckedModule } from "../../core/install/moduleFiles";
import { SourceHostError, type Database, type SourceHost, type SourceTreeEntry } from "../../platform/contracts";
import { logError } from "../http/log";
import { CHECK_WORKFLOW, planRelease, type Plan, type PlannedFile } from "./githubPlan";
import type { Installer, RunningBuild } from "../../core/install/installer";
import { createJobStore } from "./jobStore";

export interface InstallTuning {
  readonly checkStartSeconds: number;
  readonly checkTimeoutSeconds: number;
  readonly filesPerStep: number;
}

export interface GitHubInstallerOptions {
  readonly host: SourceHost;
  /** The station's repository, "owner/name". */
  readonly repository: string;
  readonly database: Database;
  readonly tuning: () => Promise<InstallTuning>;
  readonly running: RunningBuild;
  readonly now?: () => number;
}

interface Data {
  /** Release to update to. */
  readonly release: { readonly repository: string; readonly version: string } | null;
  readonly module: CheckedModule | null;
  readonly branch: string;
  /** The commit the change starts from. */
  readonly head: string;
  readonly tree: string;
  readonly plan: Plan | null;
  readonly change: { readonly number: number; readonly commit: string; readonly work: string; readonly sinceUtcMs: number } | null;
}

type Next = { job: InstallJob; data: Data };

/** How long one step may hold the job before another request may take it over. */
const STEP_HOLD_MS = 60_000;
/** How many clashing files are listed. */
const CLASH_LIST = 50;

const EMPTY: Data = { release: null, module: null, branch: "", head: "", tree: "", plan: null, change: null };

const stopped = ({ job, data }: Next, reason: InstallReason, files: readonly string[] = []): Next => ({ job: { ...job, stage: "failed", reason, files: files.slice(0, CLASH_LIST) }, data: { ...data, plan: null, module: null } });

export function createGitHubInstaller(options: GitHubInstallerOptions): Installer {
  const { host, repository, running } = options;
  const now = options.now ?? Date.now;
  const store = createJobStore<Data>(options.database, now);

  /** The station's main branch as it is now, or why nothing can be installed into it. */
  async function station() {
    const branch = await host.defaultBranch(repository);
    const head = await host.commit(repository, branch);
    if (head === null) return "refused" as const;
    const files = await host.files(repository, head.tree);
    return files.some((file) => file.path === CHECK_WORKFLOW) ? { branch, head, files } : ("no_check_file" as const);
  }

  function modulePlan(module: CheckedModule, files: readonly { path: string; mode: string }[]): Plan {
    const folder = `modules/${module.id}/`;
    const added: PlannedFile[] = module.files.map((file) => ({ path: folder + file.path, mode: "100644", sha: null, from: { content: file.content } }));
    const kept = new Set(added.map((file) => file.path));
    return { files: added, removes: files.filter((file) => file.path.startsWith(folder) && !kept.has(file.path)), texts: [] };
  }

  async function prepare(current: Next): Promise<Next> {
    const found = await station();
    if (typeof found === "string") return stopped(current, found);
    const { job, data } = current;
    const at = { branch: found.branch, head: found.head.sha, tree: found.head.tree };
    const plan =
      data.module !== null
        ? modulePlan(data.module, found.files)
        : await planRelease(host, { repository, branch: found.branch, files: found.files }, { ...data.release!, current: running.version });
    if (plan === "no_base") return stopped(current, "no_base");
    if ("clashes" in plan) return stopped(current, "clash", plan.clashes);
    return { job: { ...job, stage: "copying", done: 0, total: plan.files.length }, data: { ...data, ...at, plan, module: null } };
  }

  async function copy(file: PlannedFile, release: Data["release"]): Promise<PlannedFile> {
    const from = file.from!;
    const content = "content" in from ? from.content : await host.readFile(release!.repository, from.upstream);
    return { ...file, sha: await host.writeFile(repository, content), from: null };
  }

  const workName = (job: InstallJob): string => `euno-admin/${job.kind}-${job.target}-${job.startedAtUtcMs}`;

  async function open({ job, data }: Next, plan: Plan): Promise<Next> {
    const entries: SourceTreeEntry[] = [
      ...plan.files.map(({ path, mode, sha }) => ({ path, mode, file: { sha: sha! } })),
      ...plan.texts.map(({ path, mode, text }) => ({ path, mode, file: { text } })),
      ...plan.removes.map(({ path, mode }) => ({ path, mode, file: null })),
    ];
    const title = job.kind === "update" ? `Update Euno to ${job.target}` : `Add the ${job.target} module`;
    const work = workName(job);
    const tree = await host.writeTree(repository, data.tree, entries);
    const commit = await host.writeCommit(repository, title, tree, data.head);
    // A try that got half way may have left the branch behind; removing it also closes what was opened from it.
    await host.deleteBranch(repository, work);
    await host.createBranch(repository, work, commit);
    const body = "Opened from the station's Admin pages. It is merged there once the Station check passes.";
    const change = await host.openChange(repository, { branch: work, into: data.branch, title, body });
    return { job: { ...job, stage: "checking", done: 0, total: 0, link: change.url }, data: { ...data, plan: null, change: { number: change.number, commit, work, sinceUtcMs: now() } } };
  }

  async function copying(current: Next): Promise<Next> {
    const { job, data } = current;
    const plan = data.plan!;
    const { filesPerStep } = await options.tuning();
    const waiting = plan.files.filter((file) => file.sha === null).slice(0, filesPerStep);
    if (waiting.length === 0) return open(current, plan);
    const copied = new Map<string, PlannedFile>();
    // One at a time: GitHub asks that writes are not sent all at once.
    for (const file of waiting) copied.set(file.path, await copy(file, data.release));
    const files = plan.files.map((file) => copied.get(file.path) ?? file);
    return { job: { ...job, done: files.filter((file) => file.sha !== null).length }, data: { ...data, plan: { ...plan, files } } };
  }

  async function check(current: Next): Promise<Next> {
    const { job, data } = current;
    const change = data.change!;
    const found = await host.checks(repository, change.commit);
    if (found.some((one) => one.state === "failed")) return stopped(current, "check_failed");
    const ours = found.filter((one) => one.workflow === CHECK_WORKFLOW);
    if (ours.some((one) => one.state === "passed") && found.every((one) => one.state !== "waiting")) return { job: { ...job, stage: "merging" }, data };
    const { checkStartSeconds, checkTimeoutSeconds } = await options.tuning();
    const waited = now() - change.sinceUtcMs;
    if (!ours.some((one) => one.state === "passed" || one.state === "waiting") && waited > checkStartSeconds * 1_000) return stopped(current, "no_check");
    return waited > checkTimeoutSeconds * 1_000 ? stopped(current, "check_slow") : current;
  }

  /** Closing is tidying: a failure to tidy never hides what happened. */
  async function close(change: NonNullable<Data["change"]>): Promise<void> {
    await host.closeChange(repository, change.number).catch((error: unknown) => logError("install_close_failed", error));
    await host.deleteBranch(repository, change.work).catch((error: unknown) => logError("install_close_failed", error));
  }

  /** The station's branch holds the change: it was merged, even if the answer saying so was lost. */
  async function holds(head: string, commit: string): Promise<boolean> {
    return head === commit || (await host.isAhead(repository, commit, head));
  }

  async function merge(current: Next): Promise<Next> {
    const { job, data } = current;
    const change = data.change!;
    // The checks ran on top of `head`. If the station moved since, what they passed is not what would be merged.
    const head = await host.commit(repository, data.branch);
    const moved = head?.sha !== data.head;
    const merged = moved ? head !== null && (await holds(head.sha, change.commit)) : await host.merge(repository, change.number, change.commit);
    if (!merged) return stopped(current, "moved");
    await host.deleteBranch(repository, change.work).catch((error: unknown) => logError("install_close_failed", error));
    return { job: { ...job, stage: "building" }, data: { ...data, change: null } };
  }

  const STEPS: Partial<Record<InstallJob["stage"], (current: Next) => Promise<Next>>> = { preparing: prepare, copying, checking: check, merging: merge };

  /** What a step that threw leaves behind: a refused key stops it; anything else is tried again until it is too old. */
  async function failed(current: Next, error: unknown): Promise<Next> {
    logError("install_step_failed", error);
    if (error instanceof SourceHostError && error.kind === "refused") return stopped(current, "refused");
    const { checkTimeoutSeconds } = await options.tuning();
    return now() - current.job.changedAtUtcMs > checkTimeoutSeconds * 1_000 ? stopped(current, "unavailable") : current;
  }

  /** Built and running: nothing else says so, so the running build is looked at. */
  function seen(job: InstallJob): InstallJob {
    if (job.stage !== "building") return job;
    const live = job.kind === "update" ? running.version === job.target : running.modules.has(job.target) && (job.targetVersion === null || running.modules.get(job.target) === job.targetVersion);
    return live ? { ...job, stage: "done" } : job;
  }

  /** Nothing is left open on the repository by an install that stopped. */
  async function tidy({ job, data }: Next): Promise<void> {
    if (data.change !== null) return close(data.change);
    await host.deleteBranch(repository, workName(job)).catch((error: unknown) => logError("install_close_failed", error));
  }

  /** Saves what a step did, unless the install was stopped meanwhile: then what the step opened is closed again. */
  async function keep(job: InstallJob, data: Data, revision: number): Promise<InstallJob | null> {
    if ((await store.write({ job, data, busyUntilUtcMs: 0 }, revision)) !== null) return seen(job);
    const stands = await store.read();
    if (stands?.value.job.startedAtUtcMs !== job.startedAtUtcMs && data.change !== null) await close(data.change);
    return stands?.value.job ?? null;
  }

  async function begin(job: InstallJob, data: Data): Promise<InstallJob | "busy"> {
    return (await store.start(job, data)) ? job : "busy";
  }

  return {
    kind: "github",
    async check() {
      try {
        const found = await station();
        if (typeof found === "string") return found;
        // Proves the key may read check results, before anything is opened.
        await host.checks(repository, found.head.sha);
        return "ok";
      } catch (error) {
        logError("install_setup_check_failed", error);
        return error instanceof SourceHostError ? error.kind : "unavailable";
      }
    },
    async job() {
      const held = await store.read();
      return held === null ? null : seen(held.value.job);
    },
    startUpdate: ({ version, repository: from }) => begin(newJob("update", version, null, now()), { ...EMPTY, release: { repository: from, version } }),
    startModule: (module) => begin(newJob("module", module.id, module.version, now()), { ...EMPTY, module }),
    async step() {
      const held = await store.read();
      if (held === null) return null;
      const run = STEPS[held.value.job.stage];
      if (run === undefined || held.value.busyUntilUtcMs > now()) return seen(held.value.job);
      const claimed = await store.write({ ...held.value, busyUntilUtcMs: now() + STEP_HOLD_MS }, held.revision);
      if (claimed === null) return seen(held.value.job);
      const current: Next = { job: held.value.job, data: held.value.data };
      const next = await run(current).catch((error: unknown) => failed(current, error));
      if (next.job.stage === "failed") await tidy(next);
      // An install that waits keeps its time of last change, which is how one that never moves is given up.
      const job = next === current ? current.job : { ...next.job, changedAtUtcMs: now() };
      return keep(job, next.data, claimed.revision);
    },
    async cancel() {
      const held = await store.read();
      // A merge may already be on its way: stopping then could not promise that nothing changed.
      if (held === null || held.value.job.stage === "merging") return;
      const { change } = held.value.data;
      await store.clear();
      if (change !== null && !FINISHED.has(held.value.job.stage)) await close(change);
    },
  };
}
