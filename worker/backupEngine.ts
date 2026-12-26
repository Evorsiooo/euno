import type { TableCopy } from "../platform/adapters/backup/databaseCopy";
import type { SqlBackupState } from "../platform/adapters/backup/SqlBackupState";
import type { BackupBucket, BackupPreset, BackupStorageRecord, BackupSummary, ObjectStorage } from "../platform/contracts";
import type { SettingsOf } from "../platform/settings/groups";
import { backupPiece } from "./backupSteps";
import type { StepContext } from "./backupContext";
import { INDEX_KEY, newBackup, newRestore, putJson, readIndex, type RestoreWork, type Work } from "./backupLayout";
import { CannotRestore, restorePiece } from "./restoreSteps";
import { sharedWithSongs } from "./backupShared";

export type BackupSettings = SettingsOf<"backups">;

export interface BackupDeps {
  readonly state: SqlBackupState;
  readonly tables: TableCopy;
  readonly storage: ObjectStorage | null;
  /** `null` when the kept key cannot be opened (the session secret changed). */
  readonly bucketFor: (record: BackupStorageRecord) => Promise<BackupBucket | null>;
  readonly settings: () => Promise<BackupSettings>;
  readonly fetchFn: (url: string, init: RequestInit) => Promise<Response>;
  /** Forgets what is remembered from the database, after a restore changed it. */
  readonly reload: () => void;
  readonly newId: () => string;
  readonly now: () => number;
  readonly log: (detail: string) => void;
}

export interface Progress {
  readonly kind: "backup" | "restore";
  readonly phase: string;
  readonly files: number;
  /** Set when a restore has finished or stopped: what it could not find, and why it stopped. */
  readonly missing?: number;
  readonly names?: readonly string[];
  readonly stopped?: string;
  /** Records left out because what they point at was not in the backup. */
  readonly skipped?: number;
}

function progressOf(work: Work): Progress {
  if (work.kind === "backup") return { kind: work.then === undefined ? "backup" : "restore", phase: work.phase, files: work.files };
  if (work.phase !== "done") return { kind: "restore", phase: work.phase, files: 0 };
  return { kind: "restore", phase: "done", files: 0, missing: work.missing, names: work.names, skipped: work.skipped, ...(work.stopped === undefined ? {} : { stopped: work.stopped }) };
}

const active = (work: Work): boolean => work.kind === "backup" || work.phase !== "done";
/** What must survive a stop or a change of storage: that a restore left the station incomplete. */
function leftover(work: Work | null): RestoreWork | null {
  if (work?.kind !== "restore") return null;
  if (work.stopped !== undefined) return work;
  const halfway = work.phase !== "done" && (work.phase !== "check" || work.again === true);
  return halfway ? stopped(work, "The restore was stopped part way. Restore again.") : null;
}

/** A restore that stopped after emptying tables. A backup of the station now would be of half a station. */
const incomplete = (work: Work | null): boolean => work?.kind === "restore" && work.stopped !== undefined;
/** What is left of a restore that stops now, when the tables are already touched. */
const stopped = (work: RestoreWork, why: string): RestoreWork => ({ ...work, phase: "done", stopped: why });

const FAILED = {
  backup: "The last backup failed. Check the backup storage.",
  safety: "Nothing was restored: the backup of what is there now failed. Check the backup storage.",
  restore: "The restore stopped part way. Check the backup storage and restore again.",
} as const;

export function createBackupEngine(deps: BackupDeps) {
  const read = (state: string | null): Work | null => (state === null ? null : (JSON.parse(state) as Work));

  async function bucket(): Promise<BackupBucket | null> {
    const record = await deps.state.storage();
    return record === null ? null : deps.bucketFor(record);
  }

  async function begin(work: Work): Promise<boolean> {
    const current = read((await deps.state.job()).state);
    // A finished restore's report makes way for new work.
    if (current !== null && !active(current)) await deps.state.replace(null);
    return deps.state.begin(JSON.stringify(work), deps.now());
  }

  /** Ends work that cannot go on. A restore that has emptied tables leaves a report that says so. */
  async function giveUp(work: Work, why: string | null, ticket: number): Promise<void> {
    if (work.kind === "restore") {
      if (work.phase === "check" && work.again !== true) return deps.state.end({ error: why ?? FAILED.safety }, ticket);
      await deps.state.save(JSON.stringify(stopped(work, why ?? FAILED.restore)), ticket);
      return deps.reload();
    }
    await deps.state.end({ error: why ?? (work.then === undefined ? FAILED.backup : FAILED.safety) }, ticket);
  }

  /** One piece and the saving of it; `null` when the step is over. */
  async function piece(context: StepContext, work: Work, ticket: number): Promise<Work | null> {
    const next = work.kind === "backup" ? await backupPiece(context, work) : await restorePiece(context, work);
    if (next === null) {
      await deps.state.end({ finishedAt: deps.now() }, ticket);
      return null;
    }
    next.failures = 0;
    if (!active(next)) deps.reload();
    return (await deps.state.save(JSON.stringify(next), ticket)) && active(next) ? next : null;
  }

  /** Where backups go may have been made a song storage since it was connected: looked at as each one starts. */
  async function refuseShared(context: StepContext, work: Work): Promise<void> {
    if (work.kind !== "backup" || work.table > 0 || work.pieces.length > 0) return;
    // The check asks every storage up to twice.
    context.spend(2 + 2 * ((await context.storage?.listTargets())?.length ?? 0));
    if (await sharedWithSongs(context.bucket, (await deps.state.storage())?.bucket ?? "", context.storage, deps.newId())) throw new CannotRestore("The backup storage is also a song storage. Connect another one.");
  }

  async function advance(context: StepContext, work: Work, attempts: number, ticket: number): Promise<void> {
    // Counted before the piece runs, so a step the host cuts off counts too, and work that can never finish ends.
    work.failures += 1;
    if (work.failures > attempts) return giveUp(work, null, ticket);
    if (!(await deps.state.save(JSON.stringify(work), ticket))) return;
    let current: Work | null = work;
    try {
      await refuseShared(context, work);
      // A piece that asks nothing outside still counts as one, so a step's database queries stay few too. At least
      // one is done, however much the check took: otherwise a small budget would never move.
      do {
        context.spend(1);
        current = await piece(context, current, ticket);
      } while (current !== null && context.left > 0 && deps.now() < context.deadline);
    } catch (error) {
      const failing = current ?? work;
      deps.log(`backups: ${failing.kind} failed: ${error instanceof Error ? error.message : "unknown_error"}`);
      if (error instanceof CannotRestore || failing.failures >= attempts) return giveUp(failing, error instanceof CannotRestore ? error.message : null, ticket);
      await deps.state.save(JSON.stringify(failing), ticket);
    }
  }

  function contextFor(settings: BackupSettings, target: BackupBucket, work: Work, deadline: number): StepContext {
    const context: StepContext = {
      bucket: target,
      storage: deps.storage,
      state: deps.state,
      tables: deps.tables,
      rowsPerPiece: settings.rowsPerPiece,
      keep: settings.keep,
      safetyKeep: settings.safetyKeep,
      maxFileBytes: settings.maxFileMb * 1_000_000,
      fileTimeoutMs: settings.fileSeconds * 1_000,
      fetchFn: deps.fetchFn,
      now: deps.now,
      deadline,
      // Counted already for this step, see `advance`.
      get lastTry() {
        return work.failures >= settings.attempts;
      },
      left: settings.requestsPerStep,
      spend: (requests) => void (context.left -= requests),
    };
    return context;
  }

  /** Moves whatever is under way on by one step. Does nothing while another request is doing so. */
  async function step(): Promise<void> {
    const settings = await deps.settings();
    const target = await bucket();
    if (target === null) return;
    const started = deps.now();
    const ticket = started + settings.stepSeconds * 1_000;
    if (!(await deps.state.lease(started, ticket))) return;
    try {
      const work = read((await deps.state.job()).state);
      if (work === null || !active(work)) return;
      // Stops well before the step could be taken over.
      await advance(contextFor(settings, target, work, started + (settings.stepSeconds * 1_000) / 3), work, settings.attempts, ticket);
    } finally {
      await deps.state.release(ticket);
    }
  }

  return {
    step,

    async status(): Promise<{ readonly progress: Progress | null; readonly lastFinishedUtcMs: number | null; readonly error: string | null }> {
      const job = await deps.state.job();
      const work = read(job.state);
      return { progress: work === null ? null : progressOf(work), lastFinishedUtcMs: job.lastFinishedUtcMs, error: job.lastError };
    },

    /** The finished backups in the storage, newest first; `null` when it cannot be read. */
    async list(): Promise<readonly BackupSummary[] | null> {
      const target = await bucket();
      if (target === null) return null;
      return readIndex(target).catch((error: unknown) => {
        deps.log(`backups: list failed: ${error instanceof Error ? error.message : "unknown_error"}`);
        return null;
      });
    },

    async start(preset?: BackupPreset): Promise<boolean> {
      if ((await bucket()) === null || incomplete(read((await deps.state.job()).state))) return false;
      return begin(newBackup(deps.newId(), preset ?? (await deps.settings()).preset));
    },

    /** Backs the site up as it is, then puts back the chosen backup. */
    async restore(id: string, keepUser: string): Promise<"started" | "busy" | "not_found"> {
      const target = await bucket();
      if (target === null || !(await readIndex(target)).some((entry) => entry.id === id)) return "not_found";
      // After a restore that stopped part way there is nothing worth saving, and saving it would push out what is.
      const again = incomplete(read((await deps.state.job()).state));
      const work = again ? { ...newRestore(id, keepUser), again: true } : newBackup(deps.newId(), "light", newRestore(id, keepUser));
      return (await begin(work)) ? "started" : "busy";
    },

    /**
     * Stops what is under way, or puts away a finished restore's report. That the station is incomplete is only
     * forgotten when the admin says to keep it as it is (`accept`).
     */
    async cancel(accept = false): Promise<void> {
      const left = accept ? null : leftover(read((await deps.state.job()).state));
      await deps.state.replace(left === null ? null : JSON.stringify(left));
    },

    async changeStorage(record: BackupStorageRecord | null): Promise<void> {
      const left = leftover(read((await deps.state.job()).state));
      await deps.state.setStorage(record);
      // Also takes the ticket from a step under way, which would write the old storage's work over the new one.
      await deps.state.replace(left === null ? null : JSON.stringify(left));
    },

    /** Starts the next backup when it is due, and moves work on. Called after visits. */
    async tick(): Promise<void> {
      if ((await deps.state.storage()) === null) return;
      const settings = await deps.settings();
      const job = await deps.state.job();
      const work = read(job.state);
      if (work === null || !active(work)) {
        const due = settings.everyHours > 0 && deps.now() - job.lastStartedUtcMs >= settings.everyHours * 3_600_000;
        if (!due || incomplete(work)) return;
        await begin(newBackup(deps.newId(), settings.preset));
      }
      await step();
    },

    /** An empty index, so a new storage can be told apart from one that cannot be written. */
    async prepare(target: BackupBucket): Promise<void> {
      await putJson(target, INDEX_KEY, await readIndex(target));
    },
  };
}

export type BackupEngine = ReturnType<typeof createBackupEngine>;
