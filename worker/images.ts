import { logError } from "./http/log";
import { usageGate, type UsageCosts } from "./usageGate";
import { IMAGE_HEAD_BYTES, hashOfImageKey, imageKindOf, imageKindOfContentType, imageObjectKey } from "../core";
import { SqlImageStore } from "../platform/adapters/images";
import { SqlUploadStore } from "../platform/adapters/library";
import type { ImageStore, NewStoredObject, ObjectStorage, PendingUpload, PictureObject, PictureOwnerKind, UploadStore } from "../platform/contracts";
import { SETTINGS_GROUPS } from "../platform/settings";
import type { AppServices } from "./app";
import type { ImageRuntime, PictureAttach, PictureResult, PictureStart } from "./routes/images";

interface ImageSettings {
  readonly maxUploadBytes: number;
  readonly uploadLinkSeconds: number;
}

interface ImageDeps {
  readonly store: ImageStore;
  readonly uploads: Pick<UploadStore, "addPending" | "getPending">;
  readonly storage: ObjectStorage;
  readonly settings: () => Promise<ImageSettings>;
  /** False when the show, station or track does not exist. */
  /** Asked before a new file is taken in. */
  readonly busy?: (costs: UsageCosts) => Promise<boolean>;
  readonly ownerExists: (kind: PictureOwnerKind, id: string) => Promise<boolean>;
  readonly now: () => number;
  readonly newId: () => string;
  readonly log: (detail: string) => void;
}

/** Pictures for the rest of the app: their addresses, and taking them away with their owner. */
export type PictureService = ImageRuntime & {
  /** Takes away the pictures of many owners at once, for a bulk delete. */
  removeMany(ownerKind: PictureOwnerKind, ownerIds: readonly string[]): Promise<void>;
};

const detail = (error: unknown): string => (error instanceof Error ? error.message : "unknown_error");

type Found = { readonly reason: Extract<PictureResult, { status: "failed" }>["reason"] } | { readonly storedObjectId: string; readonly object: NewStoredObject | null; readonly pendingId: string | null };

export function makeImageRuntime(deps: ImageDeps): PictureService {
  const urlOf = (object: PictureObject): string => deps.storage.getPublicUrl(object.targetId, object.objectKey);

  /** Deletes the files of pictures nothing shows any more. A failure leaves the file in the bucket and only logs. */
  async function sweep(): Promise<void> {
    for (const object of await deps.store.releaseUnused()) {
      try {
        await deps.storage.delete(object.targetId, object.objectKey);
      } catch (error) {
        deps.log(`pictures: could not remove a stored file: ${detail(error)}`);
      }
    }
  }

  /** The reservation's own file, checked: the size that was announced and a first few bytes that show the claimed type. */
  async function checkPending(pending: PendingUpload, hash: string, maxBytes: number): Promise<Found> {
    const head = await deps.storage.head(pending.targetId, pending.objectKey);
    if (head === null) return { reason: "missing" };
    if (head.bytes !== pending.expectedBytes || head.bytes > maxBytes) return { reason: "size" };
    const first = await deps.storage.readRange(pending.targetId, pending.objectKey, { startByte: 0, endByte: Math.min(IMAGE_HEAD_BYTES, head.bytes) - 1 });
    const kind = imageKindOf(first);
    if (kind === null || kind !== imageKindOfContentType(pending.contentType)) return { reason: "format" };
    const id = deps.newId();
    const object = { id, targetId: pending.targetId, objectKey: pending.objectKey, hash, bytes: head.bytes, contentType: pending.contentType, createdAtUtcMs: deps.now() };
    return { storedObjectId: id, object, pendingId: pending.id };
  }

  async function find(userId: string, input: PictureAttach): Promise<Found> {
    const known = await deps.store.findByHash(input.hash);
    const reserved = input.uploadId === undefined ? null : await deps.uploads.getPending(input.uploadId);
    // Only the person who made a reservation may use or drop it.
    const pending = reserved !== null && reserved.createdByUserId === userId && hashOfImageKey(reserved.objectKey) === input.hash ? reserved : null;
    if (known !== null) return { storedObjectId: known.storedObjectId, object: null, pendingId: pending?.id ?? null };
    if (pending === null) return { reason: "not_found" };
    return checkPending(pending, input.hash, (await deps.settings()).maxUploadBytes);
  }

  async function reserve(userId: string, file: { hash: string; bytes: number; contentType: string }, linkSeconds: number): Promise<PictureStart> {
    const kind = imageKindOfContentType(file.contentType);
    if (kind === null) return { status: "refused", reason: "unavailable" };
    let target;
    try {
      target = await deps.storage.selectWritableTarget(file.bytes);
    } catch {
      return { status: "refused", reason: "storage_full" };
    }
    const key = imageObjectKey(file.hash, kind);
    if ((await deps.busy?.({ "storage.writes": 1, "db.rows_written": 1 })) === true) return { status: "refused", reason: "unavailable" };
    const link = await deps.storage.createPresignedPut({ targetId: target.targetId, key, contentType: file.contentType, maxBytes: file.bytes, expiresInSeconds: linkSeconds, ifNoneMatchStar: true });
    const uploadId = deps.newId();
    await deps.uploads.addPending({ id: uploadId, targetId: target.targetId, objectKey: key, expectedBytes: file.bytes, contentType: file.contentType, createdByUserId: userId, expiresAtUtcMs: link.expiresAtUtcMs, createdAtUtcMs: deps.now() });
    return { status: "upload", uploadId, uploadUrl: link.uploadUrl, contentType: file.contentType };
  }

  return {
    async start(userId, file) {
      try {
        const settings = await deps.settings();
        if (file.bytes > settings.maxUploadBytes) return { status: "refused", reason: "too_big" };
        if ((await deps.store.findByHash(file.hash)) !== null) return { status: "stored" };
        return await reserve(userId, file, settings.uploadLinkSeconds);
      } catch (error) {
        deps.log(`pictures: could not prepare an upload: ${detail(error)}`);
        return { status: "refused", reason: "unavailable" };
      }
    },

    async attach(userId, input) {
      try {
        if (!(await deps.ownerExists(input.ownerKind, input.ownerId))) return { status: "failed", reason: "not_found" };
        const found = await find(userId, input);
        if ("reason" in found) return { status: "failed", reason: found.reason };
        const attached = await deps.store.attach({ ownerKind: input.ownerKind, ownerId: input.ownerId, ...found, atUtcMs: deps.now() });
        if (!attached) return { status: "failed", reason: "retry" };
        await sweep();
        const shown = (await deps.store.forOwners(input.ownerKind, [input.ownerId])).get(input.ownerId);
        await deps.storage.refresh?.(shown === undefined ? [] : [shown.targetId]);
        return { status: "done", url: shown === undefined ? null : urlOf(shown) };
      } catch (error) {
        deps.log(`pictures: could not save a picture: ${detail(error)}`);
        return { status: "failed", reason: "retry" };
      }
    },

    async remove(ownerKind, ownerId) {
      try {
        await deps.store.detach(ownerKind, [ownerId]);
        await sweep();
        return { status: "done", url: null };
      } catch (error) {
        deps.log(`pictures: could not remove a picture: ${detail(error)}`);
        return { status: "failed", reason: "retry" };
      }
    },

    async removeMany(ownerKind, ownerIds) {
      try {
        await deps.store.detach(ownerKind, ownerIds);
        await sweep();
      } catch (error) {
        deps.log(`pictures: could not remove pictures: ${detail(error)}`);
      }
    },

    async urls(ownerKind, ownerIds) {
      const found = await deps.store.forOwners(ownerKind, ownerIds);
      await deps.storage.refresh?.([...found.values()].map((object) => object.targetId));
      return new Map([...found].map(([ownerId, object]) => [ownerId, urlOf(object)]));
    },
  };
}

/** Wires pictures to the app's own database, settings and object storage. Null when no storage is set up. */
export function createImageRuntime(services: AppServices, ownerExists: ImageDeps["ownerExists"], log: (detail: string) => void = (message) => logError("picture_error", message)): PictureService | null {
  const storage = services.storage ?? null;
  if (storage === null) return null;
  return makeImageRuntime({
    store: new SqlImageStore(services.usage.database),
    uploads: new SqlUploadStore(services.usage.database),
    storage,
    settings: async () => {
      try {
        return (await services.settings?.get("images")) ?? SETTINGS_GROUPS.images.defaults;
      } catch {
        return SETTINGS_GROUPS.images.defaults;
      }
    },
    ownerExists,
    busy: usageGate(services.usage),
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
    log,
  });
}
