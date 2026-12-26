/** Works out what an update changes in the station's repository. Reads only. */
import { mergeConfigFile } from "../../core/install/mergeConfig";
import { planUpdate } from "../../core/install/plan";
import type { SourceCommit, SourceFile, SourceHost } from "../../platform/contracts";

export interface PlannedFile {
  readonly path: string;
  readonly mode: string;
  /** The file's fingerprint once it is in the station's repository; `null` until it is copied there. */
  readonly sha: string | null;
  /** Where the content comes from while `sha` is `null`: a file of the new release, or uploaded content. */
  readonly from: { readonly upstream: string } | { readonly content: string } | null;
}

export interface Plan {
  readonly files: readonly PlannedFile[];
  readonly removes: readonly { readonly path: string; readonly mode: string }[];
  /** Merged settings files, as text. */
  readonly texts: readonly { readonly path: string; readonly mode: string; readonly text: string }[];
}

/** How far back in the station's history a commit of Euno is looked for. A stopping point, not a tuning number. */
const HISTORY_LOOKBACK = 15;

/** The workflow that checks a change before it is merged. */
export const CHECK_WORKFLOW = ".github/workflows/station-check.yml";

/** The key cannot change workflows, and a station does not need upstream's. */
const skipped = (path: string): boolean => path.startsWith(".github/");

const shaMap = (files: readonly SourceFile[]) => new Map(files.map((file) => [file.path, file.sha]));

/**
 * The release the station's code stands on: the newest commit of Euno in its own history, when that is newer than the
 * tag of the version it says it runs.
 */
async function baseOf(host: SourceHost, station: { repository: string; branch: string }, upstream: string, version: string): Promise<SourceCommit | null> {
  const tag = await host.commit(upstream, `v${version}`);
  for (const id of await host.history(station.repository, station.branch, HISTORY_LOOKBACK)) {
    const found = await host.commit(upstream, id);
    if (found !== null) return tag === null || (await host.isAhead(upstream, tag.sha, found.sha)) ? found : tag;
  }
  return tag;
}

export async function planRelease(
  host: SourceHost,
  station: { readonly repository: string; readonly branch: string; readonly files: readonly SourceFile[] },
  release: { readonly repository: string; readonly version: string; readonly current: string },
): Promise<Plan | "no_base" | { readonly clashes: readonly string[] }> {
  const next = await host.commit(release.repository, `v${release.version}`);
  const base = await baseOf(host, station, release.repository, release.current);
  if (next === null || base === null) return "no_base";
  const [was, theirs] = [await host.files(release.repository, base.tree), await host.files(release.repository, next.tree)];
  const changes = planUpdate(shaMap(was), shaMap(theirs), shaMap(station.files), skipped);
  const byPath = (files: readonly SourceFile[]) => new Map(files.map((file) => [file.path, file]));
  const [old, fresh, mine] = [byPath(was), byPath(theirs), byPath(station.files)];
  const clashes = [...changes.clashes];
  const texts: { path: string; mode: string; text: string }[] = [];
  const decode = (content: string) => new TextDecoder().decode(Uint8Array.from(atob(content), (c) => c.charCodeAt(0)));
  for (const path of changes.merge) {
    const merged = mergeConfigFile(
      decode(await host.readFile(release.repository, old.get(path)!.sha)),
      decode(await host.readFile(station.repository, mine.get(path)!.sha)),
      decode(await host.readFile(release.repository, fresh.get(path)!.sha)),
    );
    if (merged === null) clashes.push(path);
    else texts.push({ path, mode: fresh.get(path)!.mode, text: merged });
  }
  if (clashes.length > 0) return { clashes };
  return {
    files: changes.write.map((path) => ({ path, mode: fresh.get(path)!.mode, sha: null, from: { upstream: fresh.get(path)!.sha } })),
    removes: changes.remove.map((path) => ({ path, mode: mine.get(path)!.mode })),
    texts,
  };
}
