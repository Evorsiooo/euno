import { createTargetUsedBytes, SqlStorageTargetStore } from "../platform/adapters/storage";
import type { ObjectStorage, StorageTargetId } from "../platform/contracts";
import { logError } from "./http/log";
import type { UsageRuntime } from "./services";

const METRIC = "storage.bytes";

/**
 * Shows the bytes each storage holds (`storage.bytes`, one source per storage) on the Limits page. They come from the
 * app's database, so the number is a current total: it falls when files are removed and no window resets it.
 */
export function countStorageBytes(usage: Pick<UsageRuntime, "evaluator" | "database">, storage: ObjectStorage): void {
  const used = createTargetUsedBytes(usage.database);
  const added = new SqlStorageTargetStore(usage.database);
  usage.evaluator.addTotals({
    async list() {
      const names = new Map((await added.list()).map((row) => [row.id, row.name]));
      return Promise.all(
        (await storage.listTargets()).map(async ({ targetId }) => ({
          source: { metric: METRIC, provider: targetId, unit: "bytes", window: "current" as const, label: `Stored files: ${names.get(targetId) ?? "main storage"}` },
          used: await used(targetId),
        })),
      );
    },
    read: async ({ metric, provider }) => (metric === METRIC ? used(provider) : null),
  });
}

/**
 * Whether a storage may take `bytes` more under its `storage.bytes` limit. Uploads can wait, so a soft limit stops them
 * too while protection is on. When the limits cannot be read the answer is yes.
 */
export function storageLimitGate(usage: Pick<UsageRuntime, "evaluator">): (targetId: StorageTargetId, bytes: number) => Promise<boolean> {
  return async (provider, amount) => {
    try {
      return (await usage.evaluator.check({ metric: METRIC, provider, amount, optional: true })).allowed;
    } catch (error) {
      logError("usage_check_error", error);
      return true;
    }
  };
}
