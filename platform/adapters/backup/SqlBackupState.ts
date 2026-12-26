import type { BackupStorageRecord } from "../../contracts/backup";
import type { Database, StorageTargetId } from "../../contracts";

/** A stored file, with what the backup needs to know about it. */
export interface FileRow {
  readonly id: string;
  readonly key: string;
  readonly target: StorageTargetId;
  readonly bytes: number;
  readonly contentType: string;
  /** Audio of a song, in the Library or in the trash. */
  readonly song: boolean;
}

export interface JobRow {
  readonly state: string | null;
  readonly lastStartedUtcMs: number;
  readonly lastFinishedUtcMs: number | null;
  readonly lastError: string | null;
}

const EMPTY: JobRow = { state: null, lastStartedUtcMs: 0, lastFinishedUtcMs: null, lastError: null };

/** What the backup code keeps and looks up in the app database. */
export class SqlBackupState {
  constructor(private readonly db: Database) {}

  async storage(): Promise<BackupStorageRecord | null> {
    const row = (await this.db.query<Record<string, string>>("SELECT * FROM backup_storage WHERE id = 'main'")).rows[0];
    return row === undefined ? null : { endpointUrl: row.endpoint_url ?? "", region: row.region ?? "", bucket: row.bucket ?? "", accessKeyId: row.access_key_id ?? "", secretSealed: row.secret_sealed ?? "" };
  }

  /** A new storage holds none of the files copied to the old one. */
  async setStorage(record: BackupStorageRecord | null): Promise<void> {
    await this.db.batch([
      { sql: "DELETE FROM backup_storage", params: [] },
      { sql: "DELETE FROM backup_files", params: [] },
      { sql: "UPDATE backup_job SET state_json = NULL, last_error = NULL, last_started_utc_ms = 0, last_finished_utc_ms = NULL", params: [] },
      ...(record === null
        ? []
        : [{ sql: "INSERT INTO backup_storage (id, endpoint_url, region, bucket, access_key_id, secret_sealed) VALUES ('main', ?, ?, ?, ?, ?)", params: [record.endpointUrl, record.region, record.bucket, record.accessKeyId, record.secretSealed] }]),
    ]);
  }

  async job(): Promise<JobRow> {
    const row = (await this.db.query<Record<string, string | number | null>>("SELECT * FROM backup_job WHERE id = 'job'")).rows[0];
    if (row === undefined) return EMPTY;
    return {
      state: row.state_json === null ? null : String(row.state_json),
      lastStartedUtcMs: Number(row.last_started_utc_ms),
      lastFinishedUtcMs: row.last_finished_utc_ms === null ? null : Number(row.last_finished_utc_ms),
      lastError: row.last_error === null ? null : String(row.last_error),
    };
  }

  private async ensureJob(): Promise<void> {
    await this.db.execute("INSERT INTO backup_job (id, last_started_utc_ms, lease_until_utc_ms) VALUES ('job', 0, 0) ON CONFLICT(id) DO NOTHING");
  }

  /** `false` while another request works on the job. `until` is also the step's ticket: saving needs it. */
  async lease(now: number, until: number): Promise<boolean> {
    await this.ensureJob();
    return (await this.db.query("UPDATE backup_job SET lease_until_utc_ms = ? WHERE id = 'job' AND lease_until_utc_ms <= ? RETURNING id", [until, now])).rows.length > 0;
  }

  async release(ticket: number): Promise<void> {
    await this.db.execute("UPDATE backup_job SET lease_until_utc_ms = 0 WHERE id = 'job' AND lease_until_utc_ms = ?", [ticket]);
  }

  /** `false` when something is already under way. */
  async begin(state: string, now: number): Promise<boolean> {
    await this.ensureJob();
    return (await this.db.query("UPDATE backup_job SET state_json = ?, last_started_utc_ms = ?, last_error = NULL WHERE id = 'job' AND state_json IS NULL RETURNING id", [state, now])).rows.length > 0;
  }

  /** Saves progress. `false` when the job was stopped or taken over meanwhile: then nothing is written. */
  async save(state: string, ticket: number): Promise<boolean> {
    return (await this.db.query("UPDATE backup_job SET state_json = ? WHERE id = 'job' AND lease_until_utc_ms = ? RETURNING id", [state, ticket])).rows.length > 0;
  }

  async end(outcome: { readonly error: string } | { readonly finishedAt: number }, ticket: number): Promise<void> {
    if ("error" in outcome) await this.db.execute("UPDATE backup_job SET state_json = NULL, last_error = ? WHERE id = 'job' AND lease_until_utc_ms = ?", [outcome.error, ticket]);
    else await this.db.execute("UPDATE backup_job SET state_json = NULL, last_error = NULL, last_finished_utc_ms = ? WHERE id = 'job' AND lease_until_utc_ms = ?", [outcome.finishedAt, ticket]);
  }

  /** Puts `state` in place of whatever is there (nothing, when `null`) and takes the ticket from a step under way. */
  async replace(state: string | null): Promise<void> {
    await this.db.execute("UPDATE backup_job SET state_json = ?, lease_until_utc_ms = 0 WHERE id = 'job'", [state]);
  }

  async appliedMigrations(): Promise<readonly string[]> {
    // A database set up by hand (in tests) has no record.
    if ((await this.db.query("SELECT 1 AS present FROM sqlite_master WHERE name = 'schema_migrations'")).rows.length === 0) return [];
    return (await this.db.query<{ tag: string }>("SELECT tag FROM schema_migrations ORDER BY tag")).rows.map((row) => row.tag);
  }

  /** Stored files after `after` (an id), in id order. */
  async files(after: string, limit: number): Promise<readonly FileRow[]> {
    const found = await this.db.query<{ id: string; object_key: string; target_id: string; bytes: number; content_type: string; song: number }>(
      "SELECT o.id, o.object_key, o.target_id, o.bytes, o.content_type, (EXISTS (SELECT 1 FROM tracks t WHERE t.stored_object_id = o.id) OR EXISTS (SELECT 1 FROM track_trash x WHERE x.stored_object_id = o.id)) AS song FROM stored_objects o WHERE o.id > ? ORDER BY o.id LIMIT ?",
      [after, limit],
    );
    return found.rows.map((row) => ({ id: row.id, key: row.object_key, target: row.target_id, bytes: Number(row.bytes), contentType: row.content_type, song: Number(row.song) === 1 }));
  }

  /** Which of these (at most 90) have a copy in the backup storage. */
  async copiedAmong(keys: readonly string[]): Promise<ReadonlySet<string>> {
    if (keys.length === 0) return new Set();
    const found = await this.db.query<{ object_key: string }>(`SELECT DISTINCT object_key FROM backup_files WHERE object_key IN (${keys.map(() => "?").join(", ")})`, [...keys]);
    return new Set(found.rows.map((row) => row.object_key));
  }

  /** Notes that `backupId` uses these (at most 90) copies: one query, however many. */
  async markCopied(keys: readonly string[], backupId: string): Promise<void> {
    if (keys.length === 0) return;
    const statements = keys.map((key) => ({ sql: "INSERT OR IGNORE INTO backup_files (object_key, backup_id) VALUES (?, ?)", params: [key, backupId] }));
    for (let at = 0; at < statements.length; at += this.db.maxBatchSize) await this.db.batch(statements.slice(at, at + this.db.maxBatchSize));
  }

  /** Every backup that has copies noted here. */
  async backupsWithCopies(): Promise<readonly string[]> {
    return (await this.db.query<{ backup_id: string }>("SELECT DISTINCT backup_id FROM backup_files")).rows.map((row) => row.backup_id);
  }

  /** One copy `backupId` uses and no other backup does. */
  async onlyUsedBy(backupId: string): Promise<string | null> {
    const found = await this.db.query<{ object_key: string }>("SELECT object_key FROM backup_files f WHERE backup_id = ? AND NOT EXISTS (SELECT 1 FROM backup_files o WHERE o.object_key = f.object_key AND o.backup_id != f.backup_id) LIMIT 1", [backupId]);
    return found.rows[0]?.object_key ?? null;
  }

  async forgetCopy(key: string): Promise<void> {
    await this.db.execute("DELETE FROM backup_files WHERE object_key = ?", [key]);
  }

  async forgetBackup(backupId: string): Promise<void> {
    await this.db.execute("DELETE FROM backup_files WHERE backup_id = ?", [backupId]);
  }

  /** A restored file's row now says which storage really holds it. */
  async moveFile(id: string, target: StorageTargetId): Promise<void> {
    await this.db.execute("UPDATE OR IGNORE stored_objects SET target_id = ? WHERE id = ?", [target, id]);
  }

  /** What a stored file is called, for the list of what a restore could not find. */
  async songName(fileId: string): Promise<string | null> {
    const row = (await this.db.query<{ title: string; artist: string }>("SELECT title, artist FROM tracks WHERE stored_object_id = ?", [fileId])).rows[0];
    return row === undefined ? null : [row.artist, row.title].filter(Boolean).join(" - ");
  }
}
