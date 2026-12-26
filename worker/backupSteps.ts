import type { FileRow } from "../platform/adapters/backup/SqlBackupState";
import type { BackupSummary } from "../platform/contracts";
import type { StepContext } from "./backupContext";
import { INDEX_KEY, getJson, giveUpOn, listKey, manifestKey, pieceKey, poolKey, putJson, readIndex, type BackupWork, type ListedFile, type Manifest, type Work } from "./backupLayout";

/**
 * One small piece of a backup: database rows, then the list of files, then the copies, then the manifest, then the
 * removal of backups past the number kept. Each can be run again without harm, so a cut-off step loses nothing.
 */

async function databasePiece(context: StepContext, work: BackupWork): Promise<void> {
  const tables = await context.tables.tables();
  const table = tables[work.table];
  if (table === undefined) {
    work.phase = "list";
    return;
  }
  const { rows, next } = await context.tables.read(table, work.after, context.rowsPerPiece);
  if (rows.length > 0) {
    context.spend(1);
    await putJson(context.bucket, pieceKey(work.id, work.pieces.length), rows);
    work.pieces.push({ table, rows: rows.length });
  }
  if (next === null) work.table += 1;
  work.after = next ?? 0;
}

/** As many values as one statement takes on D1, less one for the backup's id. */
const MAX_KEYS = 90;

const wanted = (work: BackupWork, file: FileRow): boolean => work.preset === "full" || !file.song;

async function listPiece(context: StepContext, work: BackupWork): Promise<void> {
  const files = await context.state.files(work.fileAfter, context.rowsPerPiece);
  const last = files.at(-1);
  if (last === undefined) {
    work.phase = "copy";
    work.fileAfter = "";
    return;
  }
  const listed: ListedFile[] = files.map((file) => ({ id: file.id, key: file.key, target: file.target, bytes: file.bytes, contentType: file.contentType, copied: wanted(work, file) }));
  context.spend(1);
  await putJson(context.bucket, listKey(work.id, work.lists), listed);
  work.lists += 1;
  const held = files.filter((file) => wanted(work, file));
  work.files += held.length;
  work.bytes += held.reduce((sum, file) => sum + file.bytes, 0);
  work.fileAfter = last.id;
}

/** The file from the station's storage, or `null` when that storage does not give it. */
async function original(context: StepContext, work: BackupWork, file: FileRow): Promise<Uint8Array | null> {
  const storage = context.storage;
  if (storage === null || file.bytes > context.maxFileBytes) return null;
  context.spend(2);
  try {
    if ((await storage.head(file.target, file.key)) === null) return null;
    return await storage.readRange(file.target, file.key, { startByte: 0, endByte: file.bytes - 1 });
  } catch (error) {
    // A storage that is gone or refuses must not stop the rest, above all the backup made before a restore.
    giveUpOn(work, file.target, context.lastTry, error);
    return null;
  }
}

/** Copies one file this install has no note of, unless the backup storage has it already (another install made it). */
async function copyFile(context: StepContext, work: BackupWork, file: FileRow): Promise<void> {
  context.spend(1);
  if ((await context.bucket.size(poolKey(file.key))) !== file.bytes) {
    const bytes = await original(context, work, file);
    if (bytes === null) {
      work.left += 1;
      return;
    }
    context.spend(1);
    await context.bucket.put(poolKey(file.key), bytes, file.contentType);
  }
  await context.state.markCopied([file.key], work.id);
}

/**
 * A page of files at a time: those copied before cost no request, only a note that this backup uses them too, so one
 * step gets through many and stays within a database's queries per request (1,000 on Cloudflare's free plan).
 */
async function copyPiece(context: StepContext, work: BackupWork): Promise<void> {
  const files = await context.state.files(work.fileAfter, Math.min(context.rowsPerPiece, MAX_KEYS));
  if (files.length === 0) {
    work.phase = "finish";
    return;
  }
  const known = await context.state.copiedAmong(files.filter((file) => wanted(work, file)).map((file) => file.key));
  // Noted before anything can fail: the place reached is kept even when a later copy is not.
  await context.state.markCopied([...known], work.id);
  for (const file of files) {
    if (wanted(work, file) && !known.has(file.key)) {
      // The rest of the page is for the next step.
      if (context.left <= 0 || context.now() >= context.deadline) break;
      await copyFile(context, work, file);
      // Progress: the tries counted are for one file, not for the whole list.
      work.failures = 0;
    }
    work.fileAfter = file.id;
  }
}

/** Which backups stay: the newest `keep`, and apart from those the newest ones made before a restore. */
export function keptAndDropped(index: readonly BackupSummary[], keep: number, safetyKeep: number, holding?: string): { readonly kept: BackupSummary[]; readonly dropped: BackupSummary[] } {
  let ordinary = 0;
  let safety = 0;
  const kept: BackupSummary[] = [];
  const dropped: BackupSummary[] = [];
  for (const entry of index) {
    const place = entry.beforeRestore ? (safety += 1) <= safetyKeep : (ordinary += 1) <= keep;
    (place || entry.id === holding ? kept : dropped).push(entry);
  }
  return { kept, dropped };
}

/**
 * Which backups' notes can be cleared, with the copies only they use. None while a kept backup was made elsewhere:
 * what it uses is not noted here, so nothing is known to be unused.
 */
async function sweepable(context: StepContext, kept: readonly BackupSummary[]): Promise<string[]> {
  const noted = new Set(await context.state.backupsWithCopies());
  if (kept.some((entry) => entry.files > 0 && !noted.has(entry.id))) return [];
  const staying = new Set(kept.map((entry) => entry.id));
  // Includes backups that were stopped or failed: they are on no index.
  return [...noted].filter((id) => !staying.has(id));
}

/** Writes the manifest, then puts the backup on the index: only then does it exist. */
async function finishPiece(context: StepContext, work: BackupWork): Promise<void> {
  const manifest: Manifest = { version: 1, id: work.id, preset: work.preset, migrations: await context.state.appliedMigrations(), pieces: work.pieces, lists: work.lists };
  context.spend(3);
  await putJson(context.bucket, manifestKey(work.id), manifest);
  const summary: BackupSummary = { id: work.id, atUtcMs: context.now(), preset: work.preset, rows: work.pieces.reduce((sum, piece) => sum + piece.rows, 0), files: work.files, bytes: work.bytes, beforeRestore: work.beforeRestore, left: work.left };
  const index = [summary, ...(await readIndex(context.bucket)).filter((entry) => entry.id !== work.id)];
  const { kept, dropped } = keptAndDropped(index, context.keep, context.safetyKeep, work.then?.id);
  await putJson(context.bucket, INDEX_KEY, kept);
  work.dropped = dropped.map((entry) => entry.id);
  work.swept = await sweepable(context, kept);
  work.phase = "remove";
}

/** Removes one object of the oldest backup being dropped: its pieces first, its manifest last. */
async function removePiece(context: StepContext, work: BackupWork): Promise<void> {
  const id = work.dropped[0];
  if (id === undefined) {
    work.phase = "sweep";
    return;
  }
  context.spend(2);
  const manifest = await getJson<Manifest>(context.bucket, manifestKey(id));
  const keys = manifest === null ? [] : [...manifest.pieces.map((_, n) => pieceKey(id, n)), ...Array.from({ length: manifest.lists }, (_, n) => listKey(id, n))];
  const key = keys[work.removed];
  if (key !== undefined) {
    await context.bucket.delete(key);
    work.removed += 1;
    return;
  }
  await context.bucket.delete(manifestKey(id));
  work.dropped.shift();
  work.removed = 0;
}

/** Deletes one copied file that no kept backup uses. `true` when there is none left. */
async function sweepPiece(context: StepContext, work: BackupWork): Promise<boolean> {
  const id = work.swept[0];
  if (id === undefined) return true;
  const key = await context.state.onlyUsedBy(id);
  if (key === null) {
    await context.state.forgetBackup(id);
    work.swept.shift();
    return work.swept.length === 0;
  }
  context.spend(1);
  // Forgotten first: a step cut off between the two leaves a spare file, not a note of one that is gone.
  await context.state.forgetCopy(key);
  await context.bucket.delete(poolKey(key));
  return false;
}

const PHASES = { database: databasePiece, list: listPiece, copy: copyPiece, finish: finishPiece, remove: removePiece } as const;

/** Moves a backup on by one piece. Gives the work that follows, or `null` when all is done. */
export async function backupPiece(context: StepContext, work: BackupWork): Promise<Work | null> {
  if (work.phase !== "sweep") {
    await PHASES[work.phase](context, work);
    return work;
  }
  return (await sweepPiece(context, work)) ? (work.then ?? null) : work;
}
