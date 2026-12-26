import type { BackupBucket, ObjectStorage } from "../platform/contracts";

/**
 * Whether the backup storage is one the station keeps files in, however its address is written: a file put in it is
 * looked for through every file storage. Backups hold account details and file storages are public.
 */
export async function sharedWithSongs(bucket: BackupBucket, bucketName: string, storage: ObjectStorage | null, name: string): Promise<boolean> {
  if (storage === null) return false;
  const key = `checks/${name}`;
  await bucket.put(key, new TextEncoder().encode("ok"), "text/plain");
  try {
    await storage.refresh?.(true);
    for (const { targetId } of await storage.listTargets()) {
      // A storage that cannot be asked cannot be told apart; its own check reports it.
      // The second name is for an address that already ends in the songs' bucket: the backups then sit in a folder of it.
      for (const name of [key, `${bucketName}/${key}`]) {
        if ((await storage.head(targetId, name).catch(() => null)) !== null) return true;
      }
    }
    return false;
  } finally {
    await bucket.delete(key);
  }
}
