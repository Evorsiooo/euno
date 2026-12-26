import { SqlTrashStore } from "../platform/adapters/library";
import { createTargetStoredBytes, createTargetUsedBytes } from "../platform/adapters/storage";
import type { ObjectStorage, StorageTargetId, TrashStore, TrashedTrack } from "../platform/contracts";
import { SETTINGS_GROUPS } from "../platform/settings";
import type { AppServices } from "./app";
import { logError } from "./http/log";
import type { PictureService } from "./images";
import { storageLimitGate } from "./storageUsage";
import type { TrashRuntime } from "./routes/trash";

const DAY_MS = 86_400_000;

type TrashSettings = typeof SETTINGS_GROUPS.trash.defaults;

interface TrashDeps {
  readonly store: TrashStore;
  /** Null when no object storage is set up: there is no audio to remove. */
  readonly storage: ObjectStorage | null;
  readonly settings: () => Promise<TrashSettings>;
  /** How long an upload link works: a failed removal is not retried sooner. */
  readonly uploadLinkSeconds: () => Promise<number>;
  readonly listPageSize: () => Promise<number>;
  /** Takes away the cover pictures of purged tracks. Null when no storage is set up. */
  readonly pictures: Pick<PictureService, "removeMany"> | null;
  /** Bytes a storage holds or has promised to uploads. */
  readonly usedBytes: (targetId: StorageTargetId) => Promise<number>;
  /** Bytes of the files a storage holds (no upload reservations). */
  readonly storedBytes: (targetId: StorageTargetId) => Promise<number>;
  /** The admin's `storage.bytes` usage limit. */
  readonly mayTake: (targetId: StorageTargetId, bytes: number) => Promise<boolean>;
  readonly now: () => number;
  readonly log: (detail: string) => void;
}

/** What the rest of the app may do with the trash besides the screen's own routes. */
export interface Trash extends TrashRuntime {
  /** Deletes for good what has waited longer than the admin's number of days. One batch; the next sweep takes the rest. */
  purgeExpired(): Promise<void>;
  /**
   * When storage is full: deletes the longest-trashed songs until `bytes` more fit. `reserved` is how much of `bytes`
   * the caller already holds reservations for. False when nothing was deleted.
   */
  makeRoom(bytes: number, reserved?: number): Promise<boolean>;
}

/** Builds the trash from its parts. Kept apart from the host wiring so tests can use fakes. */
export function makeTrash(deps: TrashDeps): Trash {
  /** The only way audio leaves for good. */
  async function purge(ids: readonly string[]): Promise<number> {
    if (ids.length === 0) return 0;
    // A retry waits until no upload link made before the delete can still write the same file.
    const now = deps.now();
    const { trackIds, unused } = await deps.store.purge(ids, now, now + (await deps.uploadLinkSeconds()) * 1_000);
    // Covers first: audio that is not removed here is tried again later, a cover is not. Only the pictures of songs
    // that are gone: a song restored meanwhile keeps its own.
    if (trackIds.length > 0) await deps.pictures?.removeMany("track_cover", trackIds);
    const gone: string[] = [];
    for (const object of unused) {
      if (deps.storage === null) continue;
      try {
        await deps.storage.delete(object.targetId, object.objectKey);
        gone.push(object.storedObjectId);
      } catch (error) {
        // The track is already gone; the clean-up sweep tries the audio again.
        deps.log(`trash: could not remove stored audio: ${error instanceof Error ? error.message : "unknown_error"}`);
      }
    }
    await deps.store.forgetObjects(gone);
    return trackIds.length;
  }

  /**
   * The longest-trashed songs on one storage that free enough for `bytes` more, or none when a batch is not enough.
   * Only stored files say how much to delete: upload reservations that may never be used must not cost a song. And
   * when other people's reservations would still leave no room afterwards, nothing is deleted at all.
   */
  async function enoughOn(targetId: StorageTargetId, capBytes: number, bytes: number, reserved: number, limit: number): Promise<readonly string[]> {
    const over = (await deps.storedBytes(targetId)) + bytes - capBytes;
    if (over <= 0) return [];
    const ids: string[] = [];
    const counted = new Set<string>();
    let freed = 0;
    for (const item of await deps.store.oldest({ targetId, limit })) {
      ids.push(item.id);
      if (!counted.has(item.storedObjectId)) freed += item.bytes;
      counted.add(item.storedObjectId);
      if (freed < over) continue;
      const stillFits = (await deps.usedBytes(targetId)) + bytes - reserved - freed <= capBytes;
      return stillFits && (await deps.mayTake(targetId, Math.max(bytes - freed, 0))) ? ids : [];
    }
    return [];
  }

  return {
    async list(after) {
      const [pageSize, { keepDays }] = await Promise.all([deps.listPageSize(), deps.settings()]);
      const [rows, total, bytes] = await Promise.all([deps.store.list({ ...(after === undefined ? {} : { after }), limit: pageSize + 1 }), deps.store.count(), deps.store.bytesByTarget()]);
      const tracks: readonly TrashedTrack[] = rows.slice(0, pageSize);
      return { tracks, more: rows.length > pageSize, total, bytes: [...bytes.values()].reduce((sum, value) => sum + value, 0), keepDays };
    },
    restore: (ids) => deps.store.restore(ids),
    async deleteForGood(ids) {
      const { purgeBatch } = await deps.settings();
      const now = ids.slice(0, purgeBatch);
      await purge(now);
      return now.length;
    },
    async empty(before) {
      const { purgeBatch } = await deps.settings();
      const removed = await purge((await deps.store.oldest({ before, limit: purgeBatch })).map((item) => item.id));
      return { removed, more: (await deps.store.oldest({ before, limit: 1 })).length > 0 };
    },
    async purgeExpired() {
      const { keepDays, purgeBatch } = await deps.settings();
      if (keepDays === 0) return;
      await purge((await deps.store.oldest({ before: deps.now() - keepDays * DAY_MS, limit: purgeBatch })).map((item) => item.id));
    },
    async makeRoom(bytes, reserved = 0) {
      const { freeSpaceWhenFull, purgeBatch } = await deps.settings();
      if (!freeSpaceWhenFull || deps.storage === null) return false;
      const targets = (await deps.storage.listTargets()).filter((target) => target.enabled).sort((a, b) => a.priority - b.priority);
      for (const target of targets) {
        const ids = await enoughOn(target.targetId, target.softCapBytes, bytes, reserved, purgeBatch);
        if (ids.length === 0) continue;
        return (await purge(ids)) > 0;
      }
      return false;
    },
  };
}

/** Wires the trash to the app's own database, settings and object storage. */
export function createTrash(services: AppServices, pictures: TrashDeps["pictures"], log: (detail: string) => void = (detail) => logError("trash_error", detail)): Trash {
  const library = async () => {
    try {
      return (await services.settings?.get("library")) ?? SETTINGS_GROUPS.library.defaults;
    } catch {
      return SETTINGS_GROUPS.library.defaults;
    }
  };
  return makeTrash({
    store: new SqlTrashStore(services.usage.database),
    storage: services.storage ?? null,
    // No fallback to the seed values: when the settings cannot be read, nothing is deleted.
    settings: async () => (await services.settings?.get("trash")) ?? SETTINGS_GROUPS.trash.defaults,
    uploadLinkSeconds: async () => (await library()).uploadLinkSeconds,
    listPageSize: async () => (await library()).listPageSize,
    pictures,
    usedBytes: createTargetUsedBytes(services.usage.database),
    storedBytes: createTargetStoredBytes(services.usage.database),
    mayTake: storageLimitGate(services.usage),
    now: () => Date.now(),
    log,
  });
}
