import { createTargetUsedBytes } from "../platform/adapters/storage";
import type { ObjectStorage, StorageTargetId } from "../platform/contracts";
import type { AppServices } from "./app";
import type { StorageAdminRuntime } from "./routes/storage";

const BODY = "ok";
const TYPE = "text/plain";

interface StorageAdminDeps {
  /** Null when no storage is set up. */
  readonly storage: ObjectStorage | null;
  readonly usedBytes: (targetId: StorageTargetId) => Promise<number>;
  readonly fetchFn: (url: string, init: RequestInit) => Promise<Response>;
  readonly newId: () => string;
  readonly log: (detail: string) => void;
}

export function makeStorageAdmin(deps: StorageAdminDeps): StorageAdminRuntime {
  async function reach(storage: ObjectStorage, targetId: string): Promise<boolean> {
    const key = `checks/${deps.newId()}`;
    const link = await storage.createPresignedPut({ targetId, key, contentType: TYPE, maxBytes: BODY.length, expiresInSeconds: 60, ifNoneMatchStar: false });
    const sent = await deps.fetchFn(link.uploadUrl, { method: "PUT", headers: { "content-type": TYPE }, body: BODY });
    if (!sent.ok) return false;
    const found = await storage.head(targetId, key);
    await storage.delete(targetId, key);
    return found !== null;
  }

  return {
    async list() {
      const targets = (await deps.storage?.listTargets()) ?? [];
      return Promise.all(
        targets.map(async (target) => ({ id: target.targetId, provider: target.provider, enabled: target.enabled, softCapBytes: target.softCapBytes, usedBytes: await deps.usedBytes(target.targetId) })),
      );
    },
    async test(targetId) {
      const storage = deps.storage;
      if (storage === null || !(await storage.listTargets()).some((target) => target.targetId === targetId)) return "not_found";
      try {
        return (await reach(storage, targetId)) ? "ok" : "failed";
      } catch (error) {
        deps.log(`storage: connection test failed: ${error instanceof Error ? error.message : "unknown_error"}`);
        return "failed";
      }
    },
  };
}

export function createStorageAdmin(services: AppServices): StorageAdminRuntime {
  return makeStorageAdmin({
    storage: services.storage ?? null,
    usedBytes: createTargetUsedBytes(services.usage.database),
    fetchFn: (url, init) => fetch(url, init),
    newId: () => crypto.randomUUID(),
    log: (detail) => console.error(`euno: ${detail}`),
  });
}
