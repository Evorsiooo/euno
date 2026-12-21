import { GitHubReleaseFeed } from "../platform/adapters/github/GitHubReleaseFeed";
import type { ReleaseFeed } from "../platform/contracts";
import type { SettingsOf } from "../platform/settings";
import { compareSemver, parseSemver } from "../core/updates/semver";
import { APP_VERSION } from "../core/updates/version";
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
  readonly release: Found;
}

/** A release, `"none"` when there is none yet, or null when the check failed. */
type Found = Awaited<ReturnType<ReleaseFeed["latest"]>>;

type MakeFeed = NonNullable<UpdatesDeps["makeFeed"]>;

/**
 * The newest release, asked for at most once per period. The answer (including a failure) is kept in memory for the
 * times set in the `updates` settings, and requests that arrive together share one outbound call.
 */
function rememberedFeed(makeFeed: MakeFeed, now: () => number) {
  let remembered: Remembered | null = null;
  let running: { readonly key: string; readonly promise: Promise<Found> } | null = null;

  return async (settings: SettingsOf<"updates">): Promise<Found> => {
    const key = `${settings.repository}|${settings.maxNotesLength}`;
    if (remembered !== null && remembered.key === key && remembered.until > now()) return remembered.release;
    if (running !== null && running.key === key) return running.promise;
    const promise = makeFeed({ repository: settings.repository, timeoutMs: settings.timeoutMs, maxNotesLength: settings.maxNotesLength })
      .latest()
      .catch(() => null);
    running = { key, promise };
    const release = await promise;
    const seconds = release === null ? settings.failureCacheSeconds : settings.cacheSeconds;
    remembered = { key, until: now() + seconds * 1000, release };
    if (running?.promise === promise) running = null;
    return release;
  };
}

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
  const latest = rememberedFeed(deps.makeFeed ?? ((options) => new GitHubReleaseFeed(options)), deps.now ?? Date.now);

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
