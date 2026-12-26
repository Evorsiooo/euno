import type { SqlBackupState } from "../platform/adapters/backup/SqlBackupState";
import type { TableCopy } from "../platform/adapters/backup/databaseCopy";
import type { BackupBucket, ObjectStorage } from "../platform/contracts";

/** What one step of work may use. Every outside request is counted against `left`. */
export interface StepContext {
  readonly bucket: BackupBucket;
  /** The song storages; `null` when the host has none. */
  readonly storage: ObjectStorage | null;
  readonly state: SqlBackupState;
  readonly tables: TableCopy;
  readonly rowsPerPiece: number;
  readonly keep: number;
  readonly safetyKeep: number;
  /** Larger files are not copied: they pass through memory whole. */
  readonly maxFileBytes: number;
  /** Milliseconds one file may take to send. */
  readonly fileTimeoutMs: number;
  /** Sends a restored file to its upload link. */
  readonly fetchFn: (url: string, init: RequestInit) => Promise<Response>;
  readonly now: () => number;
  /** When a step stops taking on more, well before it could be taken over. */
  readonly deadline: number;
  /** Whether this is the last try of the piece before the work is given up. */
  readonly lastTry: boolean;
  /** Outside requests this step may still make. */
  left: number;
  readonly spend: (requests: number) => void;
}
