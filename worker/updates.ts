import { GitHubReleaseFeed } from "../platform/adapters/github/GitHubReleaseFeed";
import type { ReleaseFeed } from "../platform/contracts";
import type { SettingsOf } from "../platform/settings";
import { compareSemver, parseSemver } from "../core/updates/semver";
import { APP_VERSION } from "../core/updates/version";
import { remembered } from "./remembered";
import type { UpdatesRuntime } from "./routes/updates";

interface UpdatesDeps {
  /** Null when no settings store is set up: the check is then off. */
  readonly settings: (() => Promise<SettingsOf<"updates">>) | null;
  /** Replaceable for tests. */
  readonly makeFeed?: (options: { repository: string; timeoutMs: number; maxNotesLength: number }) => ReleaseFeed;
  readonly now?: () => number;
  readonly currentVersion?: string;
}

/** A release, `"none"` when there is none yet. */
type Found = Exclude<Awaited<ReturnType<ReleaseFeed["latest"]>>, null>;

/** True when `version` is a newer release than `current`. Text that is not a version is never newer. */
function isNewer(version: string, current: string): boolean {
  const latest = parseSemver(version);
  const here = parseSemver(current);
  return latest !== null && here !== null && compareSemver(latest, here) > 0;
}

/**
 * Builds the update check. A page view never reaches GitHub more than once per period, nothing is written to the
 * database, and with the check switched off it makes no outbound call at all.
 */
export function makeUpdatesRuntime(deps: UpdatesDeps): UpdatesRuntime {
  const current = deps.currentVersion ?? APP_VERSION;
  const makeFeed = deps.makeFeed ?? ((options) => new GitHubReleaseFeed(options));
  const read = remembered<Found>(deps.now ?? Date.now);
  const latest = (settings: SettingsOf<"updates">) =>
    read(`${settings.repository}|${settings.maxNotesLength}`, settings, () =>
      makeFeed({ repository: settings.repository, timeoutMs: settings.timeoutMs, maxNotesLength: settings.maxNotesLength }).latest(),
    );

  return {
    async check() {
      const settings = deps.settings === null ? null : await deps.settings();
      if (settings === null) return { enabled: false, current, status: "off", update: null, guideUrl: null };
      const guideUrl = `https://github.com/${settings.repository}/blob/main/docs/sync-your-repo.md`;
      if (!settings.checkEnabled) return { enabled: false, current, status: "off", update: null, guideUrl };
      const release = await latest(settings);
      if (release === null) return { enabled: true, current, status: "unknown", update: null, guideUrl };
      return { enabled: true, current, status: "ok", update: release !== "none" && isNewer(release.version, current) ? release : null, guideUrl };
    },
  };
}
