import { createTableCopy } from "../platform/adapters/backup/databaseCopy";
import { createS3BackupBucket } from "../platform/adapters/backup/s3Bucket";
import { SqlBackupState } from "../platform/adapters/backup/SqlBackupState";
import { seal, unseal } from "../platform/adapters/storage";
import type { BackupBucket, BackupStorageRecord } from "../platform/contracts";
import { SETTINGS_GROUPS } from "../platform/settings";
import type { AppServices } from "./app";
import { logError } from "./http/log";
import type { BackupRuntime, NewBackupStorage } from "./routes/backups";
import { secureAddress } from "./storageAdmin";
import { createBackupEngine, type BackupSettings } from "./backupEngine";
import { sharedWithSongs } from "./backupShared";

export interface Backups {
  readonly routes: BackupRuntime;
  /** Called after visits: moves a backup on, or starts one that is due. Never throws. */
  readonly visit: () => Promise<void>;
}

export function createBackups(services: AppServices, secret: string | null): Backups {
  const db = services.usage.database;
  const state = new SqlBackupState(db);
  const log = (detail: string): void => logError("backup_error", detail);
  // Redirects are refused: the address was checked, a place it sends us to was not.
  const fetchFn = services.publicFetch ?? ((url: string, init: RequestInit) => fetch(url, { ...init, redirect: "manual" }));
  const timeoutMs = async (): Promise<number> => (await services.settings?.get("server"))?.storageRequestTimeoutMs ?? SETTINGS_GROUPS.server.defaults.storageRequestTimeoutMs;
  const settings = async (): Promise<BackupSettings> => (await services.settings?.get("backups")) ?? SETTINGS_GROUPS.backups.defaults;

  async function bucketFor(record: BackupStorageRecord): Promise<BackupBucket | null> {
    const secretAccessKey = secret === null ? null : await unseal(secret, record.secretSealed);
    if (secretAccessKey === null) return null;
    const config = { endpointUrl: record.endpointUrl, region: record.region, bucketName: record.bucket, accessKeyId: record.accessKeyId, secretAccessKey };
    // Files are sent whole, so the backup storage gets the longer time a file may take.
    return createS3BackupBucket({ config, fetchFn, timeoutMs: Math.max(await timeoutMs(), (await settings()).fileSeconds * 1_000) });
  }

  const engine = createBackupEngine({
    state,
    tables: createTableCopy(db),
    storage: services.storage ?? null,
    bucketFor,
    settings,
    fetchFn: services.storageFetch ?? ((url, init) => fetch(url, { ...init, redirect: "manual" })),
    reload: () => {
      services.settings?.invalidate?.();
      services.cleanup?.invalidate();
    },
    newId: () => `${new Date().toISOString().slice(0, 19).replace(/[-:]/g, "")}-${crypto.randomUUID().slice(0, 8)}`,
    now: () => Date.now(),
    log,
  });

  /** Keeps the storage only once something could be written to it and read back. */
  async function connect(input: NewBackupStorage): Promise<"saved" | "invalid" | "failed"> {
    if (secret === null || !secureAddress(input.endpointUrl) || /[/\\?#]/.test(input.bucket)) return "invalid";
    const { secretAccessKey, ...rest } = input;
    const record = { ...rest, secretSealed: await seal(secret, secretAccessKey) };
    const target = await bucketFor(record);
    try {
      if (target === null) return "failed";
      // Songs and backups in one place would put the backups, with their account details, in reach of anyone.
      if (await sharedWithSongs(target, record.bucket, services.storage ?? null, crypto.randomUUID())) return "invalid";
      await engine.prepare(target);
    } catch (error) {
      log(`backups: connection test failed: ${error instanceof Error ? error.message : "unknown_error"}`);
      return "failed";
    }
    await engine.changeStorage(record);
    return "saved";
  }

  let checked = 0;
  return {
    routes: {
      async view() {
        const record = await state.storage();
        const target = record === null ? null : { endpointUrl: record.endpointUrl, bucket: record.bucket, usable: (await bucketFor(record)) !== null };
        return { storage: target, preset: (await settings()).preset, ...(await engine.status()) };
      },
      list: () => engine.list(),
      connect,
      disconnect: () => engine.changeStorage(null),
      start: (preset) => engine.start(preset),
      step: async () => {
        await engine.step();
        return engine.status();
      },
      restore: (id, userId) => engine.restore(id, userId),
      cancel: (accept) => engine.cancel(accept),
    },
    async visit() {
      try {
        const now = Date.now();
        if (now - checked < (await settings()).visitSeconds * 1_000) return;
        checked = now;
        await engine.tick();
      } catch (error) {
        log(`backups: visit failed: ${error instanceof Error ? error.message : "unknown_error"}`);
      }
    },
  };
}
