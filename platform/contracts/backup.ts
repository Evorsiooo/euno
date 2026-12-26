/** Backups of the station to a storage of its own (ADR 0002). */

/** `full` copies every file; `light` leaves the song audio where it already is. */
export type BackupPreset = "full" | "light";

/** The storage backups go to, as kept: the secret key is sealed. */
export interface BackupStorageRecord {
  readonly endpointUrl: string;
  readonly region: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretSealed: string;
}

/** One finished backup, as the storage's own index lists it, so another install can read it. */
export interface BackupSummary {
  readonly id: string;
  readonly atUtcMs: number;
  readonly preset: BackupPreset;
  readonly rows: number;
  /** Files the backup knows of, and how many bytes they are. */
  readonly files: number;
  readonly bytes: number;
  /** Made by itself just before a restore. */
  readonly beforeRestore: boolean;
  /** Files that could not be copied. */
  readonly left: number;
}

/** What the backup code does with its storage. Every call is one outside request. */
export interface BackupBucket {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** `null` when there is nothing under the key. */
  get(key: string): Promise<Uint8Array | null>;
  /** Size in bytes, or `null` when there is nothing under the key. */
  size(key: string): Promise<number | null>;
  /** Deleting a key that holds nothing succeeds. */
  delete(key: string): Promise<void>;
}
