import { GitHubReleaseFeed } from "../platform/adapters/github/GitHubReleaseFeed";
import type { ReleaseFeed } from "../platform/contracts";
import type { SettingsOf } from "../platform/settings";
import { compareSemver, parseSemver } from "../core/updates/semver";
import { APP_VERSION } from "../core/updates/version";
import { logError } from "./http/log";
import type { KeptRelease, ReleaseStore } from "./lastRelease";
import { remembered } from "./remembered";
import type { UpdatesRuntime } from "./routes/updates";

interface UpdatesDeps {
  /** Null when no settings store is set up: the check is then off. */
  readonly settings: (() => Promise<SettingsOf<"updates">>) | null;
  /** Replaceable for tests. */
  readonly makeFeed?: (options: { repository: string; timeoutMs: number; maxNotesLength: number }) => ReleaseFeed;
  /** Where the last answer is kept for every copy of the server. Without one it is only remembered in memory. */
  readonly store?: ReleaseStore;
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
 * Builds the update check. An answer is saved and reused for a period, so page views do not each reach GitHub or write
 * to the database. GitHub refuses some checks (its limit is per address, and hosts share addresses): the saved answer
 * stands in for those. With the check switched off it makes no outbound call at all.
 */
export function makeUpdatesRuntime(deps: UpdatesDeps): UpdatesRuntime {
  const current = deps.currentVersion ?? APP_VERSION;
  const makeFeed = deps.makeFeed ?? ((options) => new GitHubReleaseFeed({ ...options, onFailure: (detail) => logError("update_check_failed", detail) }));
  const now = deps.now ?? Date.now;
  const read = remembered<Found>(now);
  /** A database that cannot be read or written never breaks the check. */
  const kept = async (key: string): Promise<KeptRelease | null> => {
    const saved = (await deps.store?.read().catch((error: unknown) => void logError("update_check_read_failed", error))) ?? null;
    return saved?.key === key ? saved : null;
  };
  const latest = async (settings: SettingsOf<"updates">): Promise<Found | null> => {
    const key = `${settings.repository}|${settings.maxNotesLength}`;
    const saved = await kept(key);
    if (saved !== null && saved.askedBy === current && now() < saved.atUtcMs + settings.cacheSeconds * 1000) return saved.release;
    const asked = await read(key, settings, async () => {
      const release = await makeFeed({ repository: settings.repository, timeoutMs: settings.timeoutMs, maxNotesLength: settings.maxNotesLength }).latest();
      if (release !== null) await deps.store?.write({ key, askedBy: current, atUtcMs: now(), release }).catch((error: unknown) => logError("update_check_write_failed", error));
      return release;
    });
    return asked ?? saved?.release ?? null;
  };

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
