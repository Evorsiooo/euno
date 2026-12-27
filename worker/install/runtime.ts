/** Chooses how this host installs: by building itself, or through the station's repository. */
import { APP_VERSION } from "../../core/updates/version";
import { GitHubSourceHost } from "../../platform/adapters/github/GitHubSourceHost";
import type { ServerModule } from "../../modules/serverTypes";
import type { AppServices } from "../app";
import { connectionValues } from "../connections";
import type { InstallRuntime } from "../routes/install";
import type { UpdatesRuntime } from "../routes/updates";
import { logError } from "../http/log";
import { createGitHubInstaller } from "./githubInstaller";
import type { Installer, RunningBuild } from "../../core/install/installer";
import { FINISHED, type InstallJob } from "../../core/install/job";

export function makeInstallRuntime(
  services: AppServices,
  sessionSecret: string | null,
  modules: readonly ServerModule[],
  updates: UpdatesRuntime,
  confirmPassword: InstallRuntime["confirmPassword"],
): InstallRuntime | null {
  const settings = services.settings;
  if (settings === undefined || settings === null) return null;
  const running: RunningBuild = { version: APP_VERSION, modules: new Map(modules.map(({ manifest }) => [manifest.id, manifest.version])) };
  const own = services.installer?.(running) ?? null;
  const fromRepository = async () => {
    if (sessionSecret === null) return null;
    const database = services.usage.database;
    const values = await connectionValues(database, sessionSecret, "stationRepository");
    const repository = values?.EUNO_STATION_REPOSITORY;
    const token = values?.EUNO_STATION_KEY;
    if (repository === undefined || token === undefined) return null;
    const { timeoutMs } = await settings.get("updates");
    const host = new GitHubSourceHost({ token, timeoutMs });
    return createGitHubInstaller({ host, repository, database, running, tuning: () => settings.get("updates") });
  };
  const installer = async (): Promise<Installer | null> => own ?? (await fromRepository());
  /** Seconds until the next step is due; null once there is nothing left that a step would do. */
  const due = async (job: InstallJob | null): Promise<number | null> =>
    // A server that builds itself needs no steps, and nor does a merged change: the host builds it.
    own !== null || job === null || FINISHED.has(job.stage) || job.stage === "building" ? null : (await settings.get("updates")).installPollSeconds;
  services.later?.runs(async () => due((await (await installer())?.step()) ?? null));
  return {
    installer,
    async carryOn(job) {
      const seconds = await due(job);
      // Not being able to set the timer never fails the request: the open page still moves the install along.
      if (seconds !== null) await services.later?.in(seconds).catch((error: unknown) => logError("install_timer_failed", error));
    },
    confirmPassword,
    async update() {
      const { update } = await updates.check();
      return update === null ? null : { version: update.version, repository: (await settings.get("updates")).repository };
    },
    async limits() {
      const { moduleMaxFiles, moduleMaxBytes, installPollSeconds } = await settings.get("updates");
      return { maxFiles: moduleMaxFiles, maxBytes: moduleMaxBytes, pollSeconds: installPollSeconds };
    },
  };
}
