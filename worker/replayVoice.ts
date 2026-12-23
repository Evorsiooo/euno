import { logError } from "./http/log";
import { usageGate, type UsageCosts } from "./usageGate";
import { SqlUploadStore } from "../platform/adapters/library";
import { SqlReplayStore, SqlReplayVoiceStore } from "../platform/adapters/replays";
import type { ObjectStorage, PendingUpload, Replay, UploadStore } from "../platform/contracts";
import { SETTINGS_GROUPS, type SettingsOf } from "../platform/settings";
import type { AppServices } from "./app";
import { VOICE_TYPES, type ReplayVoiceRuntime } from "./routes/replayVoice";

interface VoiceDeps {
  readonly replays: Pick<SqlReplayStore, "open" | "get">;
  readonly store: SqlReplayVoiceStore;
  readonly uploads: Pick<UploadStore, "addPending" | "getPending">;
  /** Asked before a new recording file is taken in. */
  readonly busy?: (costs: UsageCosts) => Promise<boolean>;
  readonly storage: ObjectStorage;
  readonly settings: () => Promise<SettingsOf<"replays">>;
  readonly now: () => number;
  readonly newId: () => string;
  readonly log: (detail: string) => void;
}

/** The first bytes each kind of recording starts with: WebM's EBML header, MP4's `ftyp` box, Ogg's capture word. */
const MARKS: Readonly<Record<keyof typeof VOICE_TYPES, { readonly at: number; readonly bytes: readonly number[] }>> = {
  "audio/webm": { at: 0, bytes: [0x1a, 0x45, 0xdf, 0xa3] },
  "audio/mp4": { at: 4, bytes: [0x66, 0x74, 0x79, 0x70] },
  "audio/ogg": { at: 0, bytes: [0x4f, 0x67, 0x67, 0x53] },
};

const prefix = (replayId: string): string => `replay-voice/${replayId}/`;

export function makeReplayVoice(deps: VoiceDeps): ReplayVoiceRuntime {
  /** The replay, if this person hosted it and it is on or has only just ended. */
  async function hosted(userId: string, channelId: string, replayId: string): Promise<Replay | null> {
    const replay = await deps.replays.get(replayId);
    if (replay === null || replay.channelId !== channelId || replay.hostUserId !== userId) return null;
    const { voiceLateSeconds, recordVoice } = await deps.settings();
    if (!recordVoice) return null;
    return replay.endedAtUtcMs === null || deps.now() - replay.endedAtUtcMs <= voiceLateSeconds * 1_000 ? replay : null;
  }

  async function remove(files: readonly { readonly targetId: string; readonly objectKey: string }[]): Promise<boolean> {
    const stored = files.map((file) => ({ targetId: file.targetId, key: file.objectKey }));
    try {
      if (deps.storage.deleteAll !== undefined) await deps.storage.deleteAll(stored);
      else for (const file of stored) await deps.storage.delete(file.targetId, file.key);
      return true;
    } catch (error) {
      deps.log(`replays: could not remove voice files: ${error instanceof Error ? error.message : "unknown_error"}`);
      return false;
    }
  }

  /** True when the stored file is the size announced and begins the way its type does. */
  async function sound(pending: PendingUpload): Promise<boolean> {
    const head = await deps.storage.head(pending.targetId, pending.objectKey);
    if (head === null || head.bytes !== pending.expectedBytes) return false;
    const mark = MARKS[pending.contentType as keyof typeof VOICE_TYPES];
    const end = mark.at + mark.bytes.length;
    if (head.bytes < end) return false;
    const first = await deps.storage.readRange(pending.targetId, pending.objectKey, { startByte: 0, endByte: end - 1 });
    return mark.bytes.every((byte, index) => first[mark.at + index] === byte);
  }

  return {
    async show(userId, channelId) {
      const settings = await deps.settings();
      const replay = settings.recordVoice ? (await deps.replays.open(channelId)).find((open) => open.hostUserId === userId) : undefined;
      return { replayId: replay?.id ?? null, segmentSeconds: settings.voiceSegmentSeconds, bitsPerSecond: settings.voiceBitsPerSecond };
    },

    async reserve(userId, file) {
      const settings = await deps.settings();
      if ((await hosted(userId, file.channelId, file.replayId)) === null) return null;
      if (file.bytes > settings.maxVoiceSegmentBytes || (await deps.store.count(file.replayId)) >= settings.maxVoiceSegments) return null;
      if ((await deps.busy?.({ "storage.writes": 1, "db.rows_written": 1 })) === true) return null;
      const target = await deps.storage.selectWritableTarget(file.bytes);
      const key = `${prefix(file.replayId)}${deps.newId()}.${VOICE_TYPES[file.contentType]}`;
      const link = await deps.storage.createPresignedPut({ targetId: target.targetId, key, contentType: file.contentType, maxBytes: file.bytes, expiresInSeconds: settings.voiceUploadLinkSeconds, ifNoneMatchStar: true });
      const uploadId = deps.newId();
      await deps.uploads.addPending({ id: uploadId, targetId: target.targetId, objectKey: key, expectedBytes: file.bytes, contentType: file.contentType, createdByUserId: userId, expiresAtUtcMs: link.expiresAtUtcMs, createdAtUtcMs: deps.now() });
      return { uploadId, uploadUrl: link.uploadUrl, contentType: file.contentType };
    },

    async finish(userId, file) {
      const replay = await hosted(userId, file.channelId, file.replayId);
      const pending = await deps.uploads.getPending(file.uploadId);
      // Only the person who made a reservation may use it, and only for the show it was made for.
      if (replay === null || pending === null || pending.createdByUserId !== userId || !pending.objectKey.startsWith(prefix(file.replayId))) return false;
      // Counted again here: links can be asked for faster than files arrive.
      const { maxVoiceSegments, voiceSegmentSeconds } = await deps.settings();
      if ((await deps.store.count(replay.id)) >= maxVoiceSegments) return false;
      // A file that is wrong stays reserved until the reservation runs out, when the clean-up removes it.
      if (!(await sound(pending))) return false;
      const id = deps.newId();
      // Not a hash of the bytes: recordings are never shared, and must never be taken for a track with the same hash.
      const object = { id, targetId: pending.targetId, objectKey: pending.objectKey, hash: `voice:${id}`, bytes: pending.expectedBytes, contentType: pending.contentType, createdAtUtcMs: deps.now() };
      const atMs = Math.max(0, deps.now() - file.agoMs - replay.startedAtUtcMs);
      // The browser says how long it is; it cannot be far past the length it was asked to record.
      const durationMs = Math.min(file.durationMs, 2 * voiceSegmentSeconds * 1_000);
      const added = await deps.store.add({ pendingId: pending.id, object, replayId: replay.id, atMs, durationMs });
      if (!added) await remove([pending]);
      return added;
    },

    /** Removes some of a replay's voice files. True when none are left. A host limits how much one request may do. */
    async discard(replayId) {
      const { voiceDeletesPerRequest } = await deps.settings();
      const files = await deps.store.files(replayId, voiceDeletesPerRequest);
      if (files.length > 0) {
        if (!(await remove(files))) throw new Error("voice_delete_failed");
        await deps.store.forget(files.map((file) => file.storedObjectId));
      }
      return (await deps.store.count(replayId)) === 0;
    },
  };
}

/** Wires voice recordings to the app's own database, settings and object storage. Null when no storage is set up. */
export function createReplayVoice(services: AppServices, log: (detail: string) => void = (message) => logError("replay_voice_error", message)): ReplayVoiceRuntime | null {
  const storage = services.storage ?? null;
  if (storage === null) return null;
  return makeReplayVoice({
    replays: new SqlReplayStore(services.usage.database),
    store: new SqlReplayVoiceStore(services.usage.database),
    uploads: new SqlUploadStore(services.usage.database),
    storage,
    busy: usageGate(services.usage),
    settings: async () => (await services.settings?.get("replays")) ?? SETTINGS_GROUPS.replays.defaults,
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
    log,
  });
}
