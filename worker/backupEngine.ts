import type { TableCopy } from "../platform/adapters/backup/databaseCopy";
import type { SqlBackupState } from "../platform/adapters/backup/SqlBackupState";
import type { BackupBucket, BackupPreset, BackupStorageRecord, BackupSummary, ObjectStorage } from "../platform/contracts";
import type { SettingsOf } from "../platform/settings/groups";
import { backupPiece } from "./backupSteps";
import type { StepContext } from "./backupContext";
import { INDEX_KEY, newBackup, newRestore, putJson, readIndex, type Work } from "./backupLayout";
import { CannotRestore, restorePiece } from "./restoreSteps";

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
  /** Set when a restore has finished: what it could not find. */
  readonly missing?: number;
  readonly names?: readonly string[];
}

const progressOf = (work: Work): Progress =>
  work.kind === "backup"
    ? { kind: work.then === undefined ? "backup" : "restore", phase: work.phase, files: work.files }
    : { kind: "restore", phase: work.phase, files: 0, ...(work.phase === "done" ? { missing: work.missing, names: work.names } : {}) };

const active = (work: Work): boolean => work.kind === "backup" || work.phase !== "done";

export function createBackupEngine(deps: BackupDeps) {
  const read = (state: string | null): Work | null => (state === null ? null : (JSON.parse(state) as Work));

  async function bucket(): Promise<BackupBucket | null> {
    const record = await deps.state.storage();
    return record === null ? null : deps.bucketFor(record);
  }

  async function begin(work: Work): Promise<boolean> {
    const current = read((await deps.state.job()).state);
    // A finished restore's report makes way for new work.
    if (current !== null && !active(current)) await deps.state.cancel();
    return deps.state.begin(JSON.stringify(work), deps.now());
  }

  /** Saves where the work got to; a step that failed too often ends it. */
  async function failed(work: Work, error: unknown, attempts: number): Promise<void> {
    deps.log(`backups: ${work.kind} failed: ${error instanceof Error ? error.message : "unknown_error"}`);
    work.failures += 1;
    if (error instanceof CannotRestore) return deps.state.end({ error: error.message });
    if (work.failures >= attempts) return deps.state.end({ error: work.kind === "backup" ? "The last backup failed. Check the backup storage." : "The restore stopped. Check the backup storage and start it again." });
    await deps.state.save(JSON.stringify(work));
  }

  async function advance(context: StepContext, work: Work, attempts: number, deadline: number): Promise<void> {
    let current: Work = work;
    try {
      // A piece that asks nothing outside still counts as one, so a step's database queries stay few too.
      while (context.left > 0 && deps.now() < deadline) {
        context.spend(1);
        const next = current.kind === "backup" ? await backupPiece(context, current) : await restorePiece(context, current);
        if (next === null) return await deps.state.end({ finishedAt: deps.now() });
        next.failures = 0;
        if (current.kind === "restore" && next.kind === "restore" && next.phase === "done") deps.reload();
        if (!(await deps.state.save(JSON.stringify(next))) || !active(next)) return;
        current = next;
      }
    } catch (error) {
      await failed(current, error, attempts);
    }
  }

  /** Moves whatever is under way on by one step. Does nothing while another request is doing so. */
  async function step(): Promise<void> {
    const settings = await deps.settings();
    const target = await bucket();
    if (target === null) return;
    const started = deps.now();
    if (!(await deps.state.lease(started, started + settings.stepSeconds * 1_000))) return;
    try {
      const work = read((await deps.state.job()).state);
      if (work === null || !active(work)) return;
      const context: StepContext = {
        bucket: target,
        storage: deps.storage,
        state: deps.state,
        tables: deps.tables,
        rowsPerPiece: settings.rowsPerPiece,
        keep: settings.keep,
        fetchFn: deps.fetchFn,
        now: deps.now,
        left: settings.requestsPerStep,
        spend: (requests) => void (context.left -= requests),
      };
      // Stops well before the step could be taken over.
      await advance(context, work, settings.attempts, started + (settings.stepSeconds * 1_000) / 3);
    } finally {
      await deps.state.release();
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
      if ((await bucket()) === null) return false;
      return begin(newBackup(deps.newId(), preset ?? (await deps.settings()).preset));
    },

    /** Backs the site up as it is, then puts back the chosen backup. */
    async restore(id: string, keepUser: string): Promise<"started" | "busy" | "not_found"> {
      const target = await bucket();
      if (target === null || !(await readIndex(target)).some((entry) => entry.id === id)) return "not_found";
      return (await begin(newBackup(deps.newId(), "light", newRestore(id, keepUser)))) ? "started" : "busy";
    },

    cancel: () => deps.state.cancel(),

    /** Starts the next backup when it is due, and moves work on. Called after visits. */
    async tick(): Promise<void> {
      const record = await deps.state.storage();
      if (record === null) return;
      const settings = await deps.settings();
      const job = await deps.state.job();
      const work = read(job.state);
      if (work === null || !active(work)) {
        const due = settings.everyHours > 0 && deps.now() - job.lastStartedUtcMs >= settings.everyHours * 3_600_000;
        // A finished restore's report stays until someone has seen it.
        if (!due || work !== null) return;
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
