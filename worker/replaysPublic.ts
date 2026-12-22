import { SqlLibraryStore } from "../platform/adapters/library";
import { SqlReplayStore, SqlReplayVoiceStore } from "../platform/adapters/replays";
import type { ObjectStorage, Replay } from "../platform/contracts";
import { SETTINGS_GROUPS } from "../platform/settings";
import type { AppServices } from "./app";
import type { PublicReplay, PublicReplayRuntime } from "./routes/replaysPublic";

const summary = (replay: Replay): PublicReplay => ({
  id: replay.id,
  title: replay.title,
  hostName: replay.hostName,
  startedAtUtcMs: replay.startedAtUtcMs,
  durationMs: Math.max(0, (replay.endedAtUtcMs ?? replay.startedAtUtcMs) - replay.startedAtUtcMs),
});

export function createPublicReplays(services: AppServices): PublicReplayRuntime {
  const database = services.usage.database;
  const replays = new SqlReplayStore(database);
  const voice = new SqlReplayVoiceStore(database);
  const library = new SqlLibraryStore(database);
  const storage: ObjectStorage | null = services.storage ?? null;
  const settings = async () => (await services.settings?.get("replays")) ?? SETTINGS_GROUPS.replays.defaults;

  /** Null when the storage that holds the file is gone. */
  const addressOf = (targetId: string, key: string): string | null => {
    try {
      return storage?.getPublicUrl(targetId, key) ?? null;
    } catch {
      return null;
    }
  };

  return {
    server: async () => (await services.settings?.get("server")) ?? SETTINGS_GROUPS.server.defaults,
    async list(channelId, beforeUtcMs) {
      const { listPageSize } = await settings();
      const rows = await replays.listPublished(channelId, listPageSize + 1, beforeUtcMs);
      const page = rows.slice(0, listPageSize);
      return { replays: page.map(summary), next: rows.length > listPageSize ? (page.at(-1)?.startedAtUtcMs ?? null) : null };
    },
    async show(channelId, id) {
      const replay = await replays.get(id);
      if (replay === null || replay.channelId !== channelId || !replay.published || replay.endedAtUtcMs === null) return null;
      const [tracks, files, { allowJumping }] = await Promise.all([replays.tracks(id), voice.placed(id), settings()]);
      const audio = await library.audioOfMany([...new Set(tracks.map((track) => track.trackId))]);
      await storage?.refresh?.();
      return {
        ...summary(replay),
        description: replay.description,
        allowJumping: allowJumping && replay.allowJumping,
        tracks: tracks.map(({ atMs, trackId, title, artist, durationMs, isJingle }) => {
          const file = audio.get(trackId);
          // A jingle plays but is not named: the station leaves jingles out of what listeners read.
          const named = isJingle ? { title: "", artist: "" } : { title, artist };
          return { atMs, ...named, durationMs, isJingle, url: file === undefined ? null : addressOf(file.targetId, file.objectKey) };
        }),
        voice: files.flatMap((file) => {
          const url = addressOf(file.targetId, file.objectKey);
          return url === null ? [] : [{ atMs: file.atMs, durationMs: file.durationMs, url }];
        }),
      };
    },
  };
}
