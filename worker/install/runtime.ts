/** Chooses how this host installs: by building itself, or through the station's repository. */
import { APP_VERSION } from "../../core/updates/version";
import { GitHubSourceHost } from "../../platform/adapters/github/GitHubSourceHost";
import type { ServerModule } from "../../modules/serverTypes";
import type { AppServices } from "../app";
import { connectionValues } from "../connections";
import type { InstallRuntime } from "../routes/install";
import type { UpdatesRuntime } from "../routes/updates";
import { createGitHubInstaller } from "./githubInstaller";
import type { RunningBuild } from "../../core/install/installer";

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
  return {
    installer: async () => own ?? (await fromRepository()),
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
