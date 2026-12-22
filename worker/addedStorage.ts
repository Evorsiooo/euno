import type { StorageTargetBinding } from "../platform/adapters/cloudflare/MultiBucketObjectStorage";
import { SqlStorageTargetStore, unseal } from "../platform/adapters/storage";
import type { Database } from "../platform/contracts";

/**
 * The storages the admin added, ready to use. One whose key can no longer be opened (the session secret changed)
 * takes no new uploads until the admin types the key again. Its files stay public: their addresses need no key.
 */
export function addedStorageTargets(database: Database, secret: string | null): () => Promise<readonly StorageTargetBinding[]> {
  const store = new SqlStorageTargetStore(database);
  return async () => {
    if (secret === null) return [];
    const bindings = await Promise.all(
      (await store.list()).map(async (row): Promise<StorageTargetBinding> => {
        const opened = await unseal(secret, row.secretSealed);
        // Signed requests made with the stand-in are refused by the storage.
        const secretAccessKey = opened ?? "unreadable";
        return {
          config: { targetId: row.id, provider: "s3", publicBaseUrl: row.publicBaseUrl, softCapBytes: row.softCapBytes, priority: row.priority, enabled: row.enabled && opened !== null },
          s3: { endpointUrl: row.endpointUrl, region: row.region, bucketName: row.bucket, accessKeyId: row.accessKeyId, secretAccessKey },
        };
      }),
    );
    return bindings;
  };
}
