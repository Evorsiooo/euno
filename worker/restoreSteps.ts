import type { Row } from "../platform/adapters/backup/databaseCopy";
import type { StepContext } from "./backupContext";
import { getJson, giveUpOn, listKey, manifestKey, pieceKey, poolKey, type ListedFile, type Manifest, type RestoreWork } from "./backupLayout";

/**
 * One small piece of a restore: check the backup, empty the tables, write the rows back, then look for each file and
 * bring back the ones the backup holds. Writing a piece twice gives the same result.
 */

/** A backup this version cannot read: trying again would not help. */
export class CannotRestore extends Error {}

/**
 * What a restored row does not take from the backup. Songs in the trash get their full time again: an old date would
 * have them deleted for good at once. A storage that is not connected now comes back switched off for uploads: it may
 * have been removed on purpose.
 */
const RESTORED_AS: Readonly<Record<string, (now: number) => Readonly<Record<string, number>>>> = {
  track_trash: (now) => ({ deleted_at_utc_ms: now }),
  storage_targets: () => ({ enabled: 0 }),
};

/** How many missing files are named. The count covers the rest. */
const NAMED = 100;

async function manifestOf(context: StepContext, work: RestoreWork): Promise<Manifest> {
  context.spend(1);
  const manifest = await getJson<Manifest>(context.bucket, manifestKey(work.id));
  if (manifest === null) throw new CannotRestore("That backup is not there any more.");
  return manifest;
}

async function check(context: StepContext, work: RestoreWork): Promise<void> {
  const manifest = await manifestOf(context, work);
  const applied = new Set(await context.state.appliedMigrations());
  if (manifest.version !== 1 || manifest.migrations.some((tag) => !applied.has(tag))) throw new CannotRestore("That backup is from a newer version. Update the site first.");
  work.phase = "clear";
}

/** Apart from the check, so that "emptying" is on record before anything is emptied. */
async function clear(context: StepContext, work: RestoreWork): Promise<void> {
  await context.tables.clear(await context.tables.tables(), work.keepUser);
  work.phase = "rows";
}

async function rows(context: StepContext, work: RestoreWork): Promise<void> {
  const manifest = await manifestOf(context, work);
  const piece = manifest.pieces[work.piece];
  if (piece === undefined) {
    work.phase = "files";
    await context.storage?.refresh?.(true);
    return;
  }
  // A table this version no longer has is skipped.
  if ((await context.tables.tables()).includes(piece.table)) {
    context.spend(1);
    const found = await getJson<Row[]>(context.bucket, pieceKey(work.id, work.piece));
    if (found === null) throw new CannotRestore("That backup is not complete.");
    const rows = found.map((row) => ({ ...row, ...RESTORED_AS[piece.table]?.(context.now()) }));
    // A piece that needed writing row by row used many queries: the step ends there.
    const left = await context.tables.write(piece.table, rows);
    if (left !== null) {
      work.skipped += left;
      context.spend(context.left);
    }
  }
  work.piece += 1;
}

async function reachable(context: StepContext, work: RestoreWork, target: string, file: ListedFile): Promise<boolean> {
  context.spend(1);
  try {
    return (await context.storage?.head(target, file.key))?.bytes === file.bytes;
  } catch (error) {
    // A storage that is gone or refuses holds nothing as far as a restore can tell.
    giveUpOn(work, target, context.lastTry, error);
    return false;
  }
}

/** A file that cannot be brought back is listed as missing; the others still are. */
async function bringBack(context: StepContext, work: RestoreWork, file: ListedFile): Promise<boolean> {
  return putBack(context, file).catch((error: unknown) => {
    // Not put against the file's own storage: the backup or the storage being written to may be what failed.
    giveUpOn(work, null, context.lastTry, error);
    return false;
  });
}

async function putBack(context: StepContext, file: ListedFile): Promise<boolean> {
  const storage = context.storage;
  if (storage === null || !file.copied) return false;
  context.spend(2);
  const bytes = await context.bucket.get(poolKey(file.key));
  if (bytes === null) return false;
  const target = await storage.selectWritableTarget(bytes.byteLength);
  const link = await storage.createPresignedPut({ targetId: target.targetId, key: file.key, contentType: file.contentType, maxBytes: bytes.byteLength, expiresInSeconds: 600, ifNoneMatchStar: false });
  const sent = await context.fetchFn(link.uploadUrl, { method: "PUT", headers: { "content-type": file.contentType }, body: bytes as Uint8Array<ArrayBuffer>, signal: AbortSignal.timeout(context.fileTimeoutMs) });
  await sent.body?.cancel();
  if (!sent.ok) throw new Error(`restoring a file answered ${sent.status}`);
  await context.state.moveFile(file.id, target.targetId);
  return true;
}

/** Where it should be, then every other storage, then the backup's own copy. */
async function findFile(context: StepContext, work: RestoreWork, file: ListedFile): Promise<boolean> {
  if (await reachable(context, work, file.target, file)) return true;
  for (const { targetId } of (await context.storage?.listTargets()) ?? []) {
    if (targetId === file.target || !(await reachable(context, work, targetId, file))) continue;
    await context.state.moveFile(file.id, targetId);
    return true;
  }
  return bringBack(context, work, file);
}

async function files(context: StepContext, work: RestoreWork): Promise<void> {
  const manifest = await manifestOf(context, work);
  if (work.list >= manifest.lists) {
    work.phase = "done";
    return;
  }
  context.spend(1);
  const listed = (await getJson<ListedFile[]>(context.bucket, listKey(work.id, work.list))) ?? [];
  // As many as this step has room for; the list is read again next time.
  do {
    const file = listed[work.at];
    if (file === undefined) break;
    if (!(await findFile(context, work, file))) {
      work.missing += 1;
      const name = await context.state.songName(file.id);
      if (name !== null && work.names.length < NAMED) work.names.push(name);
    }
    work.at += 1;
    work.failures = 0;
  } while (context.left > 0 && context.now() < context.deadline);
  if (work.at >= listed.length) {
    work.list += 1;
    work.at = 0;
  }
}

const PHASES = { check, clear, rows, files } as const;

export async function restorePiece(context: StepContext, work: RestoreWork): Promise<RestoreWork> {
  if (work.phase !== "done") await PHASES[work.phase](context, work);
  return work;
}
