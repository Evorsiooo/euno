import { logError } from "./http/log";
import { AUDIO_CONTENT_TYPES, AUDIO_HEAD_BYTES, SHA256_HEX, audioKindOf, audioKindOfContentType, audioObjectKey, hasAudioStructure, hashOfAudioKey } from "../core";
import { SqlUploadStore } from "../platform/adapters/library";
import type { MetricRegistry } from "../platform/adapters/usage/registry";
import type { NewStoredObject, ObjectStorage, UploadStore, UsageCheckRequest, UsageDecision } from "../platform/contracts";
import { SETTINGS_GROUPS } from "../platform/settings";
import type { AppServices } from "./app";
import type { Trash } from "./trash";
import { cuesAreValid } from "./library";
import type { FinishItem, FinishResult, StartFile, StartResult, UploadRuntime } from "./routes/libraryUpload";

type UploadSettings = Awaited<ReturnType<UploadRuntime["settings"]>>;

interface UploadDeps {
  readonly store: UploadStore;
  readonly storage: ObjectStorage;
  readonly settings: () => Promise<UploadSettings>;
  /** Checks the host's usage limits for work the upload is about to cause. Null: no limits are known. */
  readonly checkUsage: ((request: UsageCheckRequest) => Promise<UsageDecision>) | null;
  /** Metrics the upload costs, with the amount for `files` files. Sources of other metrics are ignored. */
  readonly sources: () => readonly {
    readonly metric: string;
    readonly provider: string;
  }[];
  /** A trashed song uploaded again comes back instead of being stored twice. */
  readonly restore?: (trackId: string) => Promise<unknown>;
  /** When no storage can take `bytes`: frees space from the trash. True when something was freed. */
  readonly makeRoom?: (bytes: number, reserved: number) => Promise<boolean>;
  readonly now: () => number;
  readonly newId: () => string;
  readonly log: (detail: string) => void;
}

/** What one start request has asked of the storage so far. */
type Room = { made: boolean; reserved: number; coming: number };

const CAMELOT = /^(?:1[0-2]|[1-9])[AB]$/;

/** What an upload costs, per metric: database rows per new file, and requests per start (both admin settings). */
const COSTS: Readonly<Record<string, (files: number, settings: UploadSettings) => number>> = {
  "db.rows_written": (files, settings) => files * settings.rowsPerUpload,
  "storage.writes": (files) => files,
  "http.requests": (_files, settings) => settings.requestsPerUpload,
};

/** True when a finished file's details are inside the allowed bounds. Exported for tests. */
export function detailsAreValid(item: FinishItem, settings: UploadSettings): boolean {
  const tagsFit = [item.title, item.artist, item.album].every((tag) => tag.length <= settings.maxTagLength);
  const within = (value: number | null, min: number, max: number): boolean => value === null || (Number.isFinite(value) && value >= min && value <= max);
  return (
    item.title.trim().length > 0 &&
    tagsFit &&
    Number.isInteger(item.durationMs) &&
    item.durationMs >= 1 &&
    item.durationMs <= settings.maxTrackMs &&
    within(item.bpm, 20, 400) &&
    within(item.energy, 0, 1) &&
    within(item.integratedLufs, -70, 0) &&
    (item.camelotKey === null || CAMELOT.test(item.camelotKey)) &&
    // A beat is never further in than one beat of the slowest tempo allowed above.
    within(item.beatOffsetMs, 0, 3_000) &&
    cuesAreValid(item.cues, item.durationMs)
  );
}

/** Builds the upload runtime from its parts. Kept apart from the host wiring so tests can use fakes. */
export function makeUploadRuntime(deps: UploadDeps): UploadRuntime {
  /** True when a usage limit would be passed by sending `files` new files. Nothing is asked when no file needs a link. */
  async function busy(files: number, settings: UploadSettings): Promise<boolean> {
    if (deps.checkUsage === null || files === 0) return false;
    for (const source of deps.sources()) {
      const cost = COSTS[source.metric];
      if (cost === undefined) continue;
      const decision = await deps.checkUsage({ metric: source.metric, provider: source.provider, amount: cost(files, settings), optional: true });
      if (!decision.allowed) return true;
    }
    return false;
  }

  /**
   * A refused file stays in the bucket and its reservation stays too, until the reservation expires: the clean-up sweep
   * then removes whatever sits at that key. Deleting at once would let the still-valid upload link write unchecked bytes
   * again with nothing left to find them, and could remove bytes that another reservation for the same hash needs.
   */
  return {
    settings: deps.settings,
    async start(userId: string, files: readonly StartFile[]): Promise<readonly StartResult[]> {
      const settings = await deps.settings();
      try {
        const known = new Map<string, string | null>();
        for (const object of await deps.store.findByHash([...new Set(files.map((file) => file.hash))])) {
          let trackId = object.trackId ?? null;
          if (trackId === null && object.trashedTrackId != null && deps.restore !== undefined) {
            await deps.restore(object.trashedTrackId);
            trackId = object.trashedTrackId;
          }
          known.set(object.hash, trackId);
        }
        const seen = new Set<string>();
        const verdicts = files.map((file): StartResult | null => {
          const refuse = (reason: Extract<StartResult, { status: "refused" }>["reason"]): StartResult => ({ hash: file.hash, status: "refused", reason });
          if (seen.has(file.hash)) return refuse("duplicate");
          seen.add(file.hash);
          if (!SHA256_HEX.test(file.hash) || !Number.isInteger(file.bytes) || file.bytes < 1) return refuse("invalid");
          if (file.bytes > settings.maxUploadBytes) return refuse("too_big");
          const trackId = known.get(file.hash);
          if (trackId === undefined) return null;
          return { hash: file.hash, status: "exists", ...(trackId === null ? {} : { trackId }) };
        });
        const fresh = verdicts.filter((verdict) => verdict === null).length;
        const stop = await busy(fresh, settings);
        return await answerEach(userId, files, verdicts, stop, settings);
      } catch (error) {
        deps.log(`library: could not start uploads: ${error instanceof Error ? error.message : "unknown_error"}`);
        return files.map((file) => ({ hash: file.hash, status: "refused", reason: "unavailable" }));
      }
    },
    async finish(userId: string, items: readonly FinishItem[]): Promise<readonly FinishResult[]> {
      const settings = await deps.settings();
      const results: FinishResult[] = [];
      for (const item of items) {
        results.push(await finishOne(userId, item, settings));
      }
      return results;
    },
  };

  /**
   * The storage a new file goes to. When all are full, room is made in the trash once per request, for this file and
   * those still to come if that is possible.
   */
  async function targetFor(bytes: number, room: Room) {
    const select = () => deps.storage.selectWritableTarget(bytes).catch(() => null);
    const first = await select();
    if (first !== null || deps.makeRoom === undefined || room.made) return first;
    try {
      // Files already given a link in this request are not stored yet, so they are asked for too.
      room.made = (await deps.makeRoom(room.reserved + room.coming, room.reserved)) || (room.coming > bytes && (await deps.makeRoom(room.reserved + bytes, room.reserved)));
      return room.made ? await select() : null;
    } catch (error) {
      deps.log(`library: could not make room: ${error instanceof Error ? error.message : "unknown_error"}`);
      return null;
    }
  }

  /** Gives each new file a link, in order, keeping count of what this request has asked of the storage. */
  async function answerEach(userId: string, files: readonly StartFile[], verdicts: readonly (StartResult | null)[], stop: boolean, settings: UploadSettings): Promise<StartResult[]> {
    const results: StartResult[] = [];
    const room: Room = { made: false, reserved: 0, coming: files.reduce((sum, file, index) => sum + (verdicts[index] === null ? file.bytes : 0), 0) };
    for (const [index, file] of files.entries()) {
      const verdict = verdicts[index];
      if (verdict) {
        results.push(verdict);
        continue;
      }
      const result: StartResult = stop ? { hash: file.hash, status: "refused", reason: "busy" } : await reserve(userId, file, settings, room);
      results.push(result);
      room.coming -= file.bytes;
      if (result.status === "upload") room.reserved += file.bytes;
    }
    return results;
  }

  async function reserve(userId: string, file: StartFile, settings: UploadSettings, room: Room): Promise<StartResult> {
    const contentType = AUDIO_CONTENT_TYPES[file.kind];
    const target = await targetFor(file.bytes, room);
    if (target === null) return { hash: file.hash, status: "refused", reason: "storage_full" };
    const key = audioObjectKey(file.hash, file.kind);
    try {
      const link = await deps.storage.createPresignedPut({
        targetId: target.targetId,
        key,
        contentType,
        maxBytes: file.bytes,
        expiresInSeconds: settings.uploadLinkSeconds,
        ifNoneMatchStar: true,
      });
      const uploadId = deps.newId();
      await deps.store.addPending({
        id: uploadId,
        targetId: target.targetId,
        objectKey: key,
        expectedBytes: file.bytes,
        contentType,
        createdByUserId: userId,
        expiresAtUtcMs: link.expiresAtUtcMs,
        createdAtUtcMs: deps.now(),
      });
      return {
        hash: file.hash,
        status: "upload",
        uploadId,
        uploadUrl: link.uploadUrl,
        contentType,
        expiresAtUtcMs: link.expiresAtUtcMs,
      };
    } catch (error) {
      deps.log(`library: could not prepare an upload: ${error instanceof Error ? error.message : "unknown_error"}`);
      return { hash: file.hash, status: "refused", reason: "unavailable" };
    }
  }

  type Pending = NonNullable<Awaited<ReturnType<UploadStore["getPending"]>>>;
  type Inspected = { readonly reason: Extract<FinishResult, { status: "failed" }>["reason"] } | { readonly storedObjectId: string; readonly object: NewStoredObject | null };

  /** Looks at the stored bytes of a reservation: reuses audio that is already stored, or checks the new file and removes it when it is wrong. */
  async function inspect(pending: Pending, hash: string, settings: UploadSettings): Promise<Inspected> {
    const [known] = await deps.store.findByHash([hash]);
    if (known !== undefined) {
      // The same audio is already stored. Look once more that its bytes are still there before a track points at it.
      return (await deps.storage.head(known.targetId, known.objectKey)) === null ? { reason: "retry" } : { storedObjectId: known.storedObjectId, object: null };
    }
    const head = await deps.storage.head(pending.targetId, pending.objectKey);
    if (head === null) return { reason: "missing" };
    if (head.bytes !== pending.expectedBytes || head.bytes > settings.maxUploadBytes) {
      return { reason: "size" };
    }
    const first = await deps.storage.readRange(pending.targetId, pending.objectKey, { startByte: 0, endByte: Math.min(AUDIO_HEAD_BYTES, head.bytes) - 1 });
    const kind = audioKindOf(first);
    if (kind === null || kind !== audioKindOfContentType(pending.contentType)) {
      return { reason: "format" };
    }
    const read = (at: number, length: number) => deps.storage.readRange(pending.targetId, pending.objectKey, { startByte: at, endByte: at + length - 1 });
    if (!(await hasAudioStructure(kind, head.bytes, read))) return { reason: "format" };
    const id = deps.newId();
    return { storedObjectId: id, object: { id, targetId: pending.targetId, objectKey: pending.objectKey, hash, bytes: head.bytes, contentType: pending.contentType, createdAtUtcMs: deps.now() } };
  }

  async function finishOne(userId: string, item: FinishItem, settings: UploadSettings): Promise<FinishResult> {
    const fail = (reason: Extract<FinishResult, { status: "failed" }>["reason"]): FinishResult => ({ uploadId: item.uploadId, status: "failed", reason });
    try {
      const pending = await deps.store.getPending(item.uploadId);
      const hash = pending === null ? null : hashOfAudioKey(pending.objectKey);
      if (pending === null || pending.createdByUserId !== userId || hash === null) return fail("not_found");
      if (!detailsAreValid(item, settings)) return fail("invalid");
      const found = await inspect(pending, hash, settings);
      if ("reason" in found) return fail(found.reason);
      const { storedObjectId, object } = found;
      const trackId = deps.newId();
      const added = await deps.store.commit({
        pendingId: pending.id,
        object,
        track: {
          id: trackId,
          storedObjectId,
          title: item.title.trim(),
          artist: item.artist.trim(),
          album: item.album.trim(),
          durationMs: item.durationMs,
          bpm: item.bpm,
          energy: item.energy,
          camelotKey: item.camelotKey,
          beatOffsetMs: item.beatOffsetMs,
          integratedLufs: item.integratedLufs,
          cues: item.cues,
          isJingle: item.isJingle,
          allowLoopMix: item.allowLoopMix,
          createdAtUtcMs: deps.now(),
        },
      });
      return added ? { uploadId: item.uploadId, status: "added", trackId } : fail("retry");
    } catch (error) {
      deps.log(`library: could not finish an upload: ${error instanceof Error ? error.message : "unknown_error"}`);
      return fail("retry");
    }
  }
}

/** Wires uploads to the app's own database, settings, usage limits and object storage. Null when no storage is set up. */
export function createUploadRuntime(services: AppServices, trash?: Pick<Trash, "restore" | "makeRoom">, log: (detail: string) => void = (detail) => logError("upload_error", detail)): UploadRuntime | null {
  const storage = services.storage ?? null;
  if (storage === null) return null;
  const registry: MetricRegistry = services.usage.registry;
  return makeUploadRuntime({
    store: new SqlUploadStore(services.usage.database),
    storage,
    settings: async () => {
      try {
        return (await services.settings?.get("library")) ?? SETTINGS_GROUPS.library.defaults;
      } catch {
        return SETTINGS_GROUPS.library.defaults;
      }
    },
    ...(trash === undefined ? {} : { restore: (trackId: string) => trash.restore([trackId]), makeRoom: (bytes: number, reserved: number) => trash.makeRoom(bytes, reserved) }),
    checkUsage: (request) => services.usage.evaluator.check(request),
    sources: () => registry.list(),
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
    log,
  });
}
