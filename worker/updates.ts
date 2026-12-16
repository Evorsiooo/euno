import { GitHubReleaseFeed } from "../platform/adapters/github/GitHubReleaseFeed";
import type { ReleaseFeed, ReleaseInfo } from "../platform/contracts";
import type { SettingsOf } from "../platform/settings";
import { compareSemver, parseSemver } from "../platform/updates/semver";
import { APP_VERSION } from "../platform/updates/version";
import type { UpdatesRuntime } from "./routes/updates";

interface UpdatesDeps {
  /** Null when no settings store is set up: the check is then off. */
  readonly settings: (() => Promise<SettingsOf<"updates">>) | null;
  /** Replaceable for tests. */
  readonly makeFeed?: (options: { repository: string; timeoutMs: number; maxNotesLength: number }) => ReleaseFeed;
  readonly now?: () => number;
  readonly currentVersion?: string;
}

interface Remembered {
  readonly key: string;
  readonly until: number;
  readonly release: ReleaseInfo | null;
}

/**
 * Builds the update check. The answer (including a failure) is kept in memory for the times set in the `updates`
 * settings, so a page view never reaches GitHub more than once per period. Nothing is written to the database.
 * With the check switched off it makes no outbound call at all.
 */
export function makeUpdatesRuntime(deps: UpdatesDeps): UpdatesRuntime {
  const now = deps.now ?? Date.now;
  const current = deps.currentVersion ?? APP_VERSION;
  const makeFeed = deps.makeFeed ?? ((options) => new GitHubReleaseFeed(options));
  let remembered: Remembered | null = null;
  let running: { readonly key: string; readonly promise: Promise<ReleaseInfo | null> } | null = null;

  return {
    async check() {
      const settings = deps.settings === null ? null : await deps.settings();
      const guideUrl = settings === null ? null : `https://github.com/${settings.repository}/blob/main/docs/sync-your-repo.md`;
      if (settings === null || !settings.checkEnabled) {
        return { enabled: false, current, status: "off", update: null, guideUrl };
      }
      const key = `${settings.repository}|${settings.maxNotesLength}`;
      let release: ReleaseInfo | null;
      if (remembered !== null && remembered.key === key && remembered.until > now()) {
        release = remembered.release;
      } else {
        if (running === null || running.key !== key) {
          const promise = makeFeed({ repository: settings.repository, timeoutMs: settings.timeoutMs, maxNotesLength: settings.maxNotesLength })
            .latest()
            .catch(() => null);
          running = { key, promise };
          void promise.then((found) => {
            const seconds = found === null ? settings.failureCacheSeconds : settings.cacheSeconds;
            remembered = { key, until: now() + seconds * 1000, release: found };
            if (running?.promise === promise) running = null;
          });
        }
        release = await running.promise;
      }
      if (release === null) return { enabled: true, current, status: "unknown", update: null, guideUrl };
      const latest = parseSemver(release.version);
      const here = parseSemver(current);
      const newer = latest !== null && here !== null && compareSemver(latest, here) > 0;
      return { enabled: true, current, status: "ok", update: newer ? release : null, guideUrl };
    },
  };
}
