import type { FileRow } from "../platform/adapters/backup/SqlBackupState";
import type { BackupSummary } from "../platform/contracts";
import type { StepContext } from "./backupContext";
import { INDEX_KEY, getJson, listKey, manifestKey, pieceKey, poolKey, putJson, readIndex, type BackupWork, type ListedFile, type Manifest, type Work } from "./backupLayout";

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
  work.files += files.length;
  work.bytes += files.reduce((sum, file) => sum + file.bytes, 0);
  work.fileAfter = last.id;
}

/** Copies one file unless the backup storage has it already. A file its own storage lost is left out. */
async function copyFile(context: StepContext, work: BackupWork, file: FileRow): Promise<void> {
  if (await context.state.copied(file.key)) return context.state.markCopied(file.key, work.id);
  context.spend(1);
  if ((await context.bucket.size(poolKey(file.key))) !== file.bytes) {
    if (context.storage === null) return;
    context.spend(2);
    if ((await context.storage.head(file.target, file.key)) === null) return;
    const bytes = await context.storage.readRange(file.target, file.key, { startByte: 0, endByte: file.bytes - 1 });
    context.spend(1);
    await context.bucket.put(poolKey(file.key), bytes, file.contentType);
  }
  await context.state.markCopied(file.key, work.id);
}

async function copyPiece(context: StepContext, work: BackupWork): Promise<void> {
  const [file] = await context.state.files(work.fileAfter, 1);
  if (file === undefined) {
    work.phase = "finish";
    return;
  }
  if (wanted(work, file)) await copyFile(context, work, file);
  work.fileAfter = file.id;
}

/** Which backups stay: the newest `keep`, and apart from those the newest one made before a restore. */
export function keptAndDropped(index: readonly BackupSummary[], keep: number, holding?: string): { readonly kept: BackupSummary[]; readonly dropped: BackupSummary[] } {
  let ordinary = 0;
  let safety = 0;
  const kept: BackupSummary[] = [];
  const dropped: BackupSummary[] = [];
  for (const entry of index) {
    const place = entry.beforeRestore ? (safety += 1) <= 1 : (ordinary += 1) <= keep;
    (place || entry.id === holding ? kept : dropped).push(entry);
  }
  return { kept, dropped };
}

/** Writes the manifest, then puts the backup on the index: only then does it exist. */
async function finishPiece(context: StepContext, work: BackupWork): Promise<void> {
  const manifest: Manifest = { version: 1, id: work.id, preset: work.preset, migrations: await context.state.appliedMigrations(), pieces: work.pieces, lists: work.lists };
  context.spend(3);
  await putJson(context.bucket, manifestKey(work.id), manifest);
  const summary: BackupSummary = { id: work.id, atUtcMs: context.now(), preset: work.preset, rows: work.pieces.reduce((sum, piece) => sum + piece.rows, 0), files: work.files, bytes: work.bytes, beforeRestore: work.beforeRestore };
  const index = [summary, ...(await readIndex(context.bucket)).filter((entry) => entry.id !== work.id)];
  const { kept, dropped } = keptAndDropped(index, context.keep, work.then?.id);
  await putJson(context.bucket, INDEX_KEY, kept);
  work.dropped = dropped.map((entry) => entry.id);
  work.swept = [...work.dropped];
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
  const [key] = await context.state.unused(work.swept.slice(0, 90), 1);
  if (key === undefined) {
    work.swept = work.swept.slice(90);
    return work.swept.length === 0;
  }
  context.spend(1);
  await context.bucket.delete(poolKey(key));
  await context.state.forgetCopied(key);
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
