/**
 * What an update changes in a station's copy. Each map is path to a fingerprint of the file's content: `base` is the
 * release the copy is on, `theirs` the new release, `ours` the copy itself. The owner's own files are never touched.
 */
export type FileMap = ReadonlyMap<string, string>;

export interface UpdatePlan {
  /** Take the new release's file. */
  readonly write: readonly string[];
  readonly remove: readonly string[];
  /** Both changed it: merged if it is a settings file, otherwise the update stops. */
  readonly merge: readonly string[];
  readonly clashes: readonly string[];
}

/** Settings files that are merged value by value when both sides changed them. */
export const MERGED_FILES: ReadonlySet<string> = new Set(["wrangler.jsonc"]);

export function planUpdate(base: FileMap, theirs: FileMap, ours: FileMap, skip: (path: string) => boolean = () => false): UpdatePlan {
  const write: string[] = [];
  const remove: string[] = [];
  const merge: string[] = [];
  const clashes: string[] = [];
  for (const path of [...new Set([...base.keys(), ...theirs.keys()])].sort()) {
    const was = base.get(path);
    const next = theirs.get(path);
    const mine = ours.get(path);
    if (skip(path) || was === next || mine === next) continue;
    if (mine === was) (next === undefined ? remove : write).push(path);
    else if (MERGED_FILES.has(path) && was !== undefined && next !== undefined && mine !== undefined) merge.push(path);
    else clashes.push(path);
  }
  return { write, remove, merge, clashes };
}
