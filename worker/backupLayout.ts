import type { BackupBucket, BackupPreset, BackupSummary } from "../platform/contracts";

/** How a backup is laid out in its storage, and the state of the work on one. */

export const INDEX_KEY = "index.json";
export const poolKey = (key: string): string => `files/${key}`;
export const manifestKey = (id: string): string => `backups/${id}/manifest.json`;
export const pieceKey = (id: string, n: number): string => `backups/${id}/database-${n}.json`;
export const listKey = (id: string, n: number): string => `backups/${id}/files-${n}.json`;

/** Written last: a backup without one is not a backup. */
export interface Manifest {
  readonly version: 1;
  readonly id: string;
  readonly preset: BackupPreset;
  readonly migrations: readonly string[];
  /** Database pieces, in an order that can be written back as it is. */
  readonly pieces: readonly { readonly table: string; readonly rows: number }[];
  readonly lists: number;
}

export interface ListedFile {
  readonly id: string;
  readonly key: string;
  readonly target: string;
  readonly bytes: number;
  readonly contentType: string;
  /** Whether this backup holds a copy. */
  readonly copied: boolean;
}

export interface BackupWork {
  readonly kind: "backup";
  readonly id: string;
  readonly preset: BackupPreset;
  readonly beforeRestore: boolean;
  /** Files that could not be copied: their storage did not give them, or they are too large. */
  left: number;
  phase: "database" | "list" | "copy" | "finish" | "remove" | "sweep";
  table: number;
  after: number;
  pieces: { table: string; rows: number }[];
  fileAfter: string;
  lists: number;
  files: number;
  bytes: number;
  /** Older backups being removed, and how far into the first one. */
  dropped: string[];
  removed: number;
  /** Storages that failed every retry once: their other errors are not retried. */
  failing: string[];
  swept: string[];
  /** A restore to run once this backup is safe. */
  then?: RestoreWork;
  failures: number;
}

export interface RestoreWork {
  readonly kind: "restore";
  readonly id: string;
  readonly keepUser: string;
  phase: "check" | "clear" | "rows" | "files" | "done";
  /** Started over a restore that had stopped, so the station is incomplete even before this one empties anything. */
  again?: boolean;
  piece: number;
  list: number;
  at: number;
  missing: number;
  /** Records left out because what they point at was not in the backup. */
  skipped: number;
  /** Some of what could not be found, by name. */
  names: string[];
  failing: string[];
  /** Why it stopped part way. The station is then incomplete until a restore finishes. */
  stopped?: string;
  failures: number;
}

export type Work = BackupWork | RestoreWork;

/**
 * A song storage that did not answer. Thrown on, so the step is tried again, until the last try: then the file counts
 * as not there, so one dead storage cannot stop the rest. A host's own request limit says nothing about the file and
 * is always tried again.
 */
export function giveUpOn(work: Work, target: string | null, lastTry: boolean, error: unknown): void {
  const limit = /too many subrequests/i.test(error instanceof Error ? error.message : String(error));
  const known = target !== null && work.failing.includes(target);
  if (limit || (!lastTry && !known)) throw error;
  if (target !== null && !known) work.failing.push(target);
}

export const newBackup = (id: string, preset: BackupPreset, then?: RestoreWork): BackupWork => ({
  kind: "backup",
  id,
  preset,
  beforeRestore: then !== undefined,
  left: 0,
  phase: "database",
  table: 0,
  after: 0,
  pieces: [],
  fileAfter: "",
  lists: 0,
  files: 0,
  bytes: 0,
  dropped: [],
  removed: 0,
  failing: [],
  swept: [],
  failures: 0,
  ...(then === undefined ? {} : { then }),
});

export const newRestore = (id: string, keepUser: string): RestoreWork => ({ kind: "restore", id, keepUser, phase: "check", piece: 0, list: 0, at: 0, missing: 0, skipped: 0, names: [], failing: [], failures: 0 });

export async function putJson(bucket: BackupBucket, key: string, value: unknown): Promise<void> {
  await bucket.put(key, new TextEncoder().encode(JSON.stringify(value)), "application/json");
}

export async function getJson<T>(bucket: BackupBucket, key: string): Promise<T | null> {
  const bytes = await bucket.get(key);
  return bytes === null ? null : (JSON.parse(new TextDecoder().decode(bytes)) as T);
}

/** Newest first. An empty or new storage has none. */
export async function readIndex(bucket: BackupBucket): Promise<BackupSummary[]> {
  return (await getJson<BackupSummary[]>(bucket, INDEX_KEY)) ?? [];
}
