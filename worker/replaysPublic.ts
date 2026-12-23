import { SqlLibraryStore } from "../platform/adapters/library";
import { SqlReplayStore, SqlReplayVoiceStore } from "../platform/adapters/replays";
import { computeLoudnessAdjustment } from "../core/automix/loudness";
import type { ObjectStorage, Replay, ReplayDeskEvent } from "../platform/contracts";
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

export function createPublicReplays(services: AppServices, coverUrls: (ids: readonly string[]) => Promise<ReadonlyMap<string, string>> = () => Promise.resolve(new Map())): PublicReplayRuntime {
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

  /** The desk of a show, with an address and cover art for each track that is still in the Library. */
  async function deskOf(events: readonly ReplayDeskEvent[], audio: Awaited<ReturnType<SqlLibraryStore["audioOfMany"]>>, covers: ReadonlyMap<string, string>) {
    const loudness = (await services.settings?.get("loudness")) ?? SETTINGS_GROUPS.loudness.defaults;
    const air = (await services.settings?.get("studioDefaults")) ?? SETTINGS_GROUPS.studioDefaults.defaults;
    const tracks = events.flatMap((event) => {
      const id = event.payload["trackId"];
      const file = typeof id === "string" ? audio.get(id) : undefined;
      if (event.track === undefined || typeof id !== "string") return [];
      // A track gone from the Library keeps its place and its name, and is silent.
      const url = (file === undefined ? null : addressOf(file.targetId, file.objectKey)) ?? "";
      const { title, artist, durationMs, integratedLufs } = event.track;
      return [[id, { url, coverUrl: covers.get(id) ?? null, title, artist, durationMs, gainDb: computeLoudnessAdjustment({ ...loudness, integratedLufs }).gainDb }] as const];
    });
    return {
      events: events.map(({ atMs, type, payload }) => ({ atMs, type, payload })),
      tracks: Object.fromEntries(tracks),
      holdMs: air.deadAirEnabled ? air.deadAirSeconds * 1_000 : null,
    };
  }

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
      const [tracks, files, { allowJumping }, events] = await Promise.all([replays.tracks(id), voice.placed(id), settings(), replays.desk(id)]);
      const onDesk = events.flatMap((event) => (event.type === "deck.load" && typeof event.payload["trackId"] === "string" ? [event.payload["trackId"]] : []));
      const ids = [...new Set([...tracks.map((track) => track.trackId), ...onDesk])];
      const audio = await library.audioOfMany(ids);
      // A replay without its pictures still plays.
      const covers = await coverUrls(ids).catch(() => new Map<string, string>());
      await storage?.refresh?.([...audio.values(), ...files].map((file) => file.targetId));
      return {
        ...summary(replay),
        description: replay.description,
        allowJumping: allowJumping && replay.allowJumping,
        tracks: tracks.map(({ atMs, trackId, title, artist, durationMs, isJingle }) => {
          const file = audio.get(trackId);
          // A jingle plays but is not named: the station leaves jingles out of what listeners read.
          const named = isJingle ? { title: "", artist: "" } : { title, artist };
          const coverUrl = isJingle ? null : (covers.get(trackId) ?? null);
          return { atMs, ...named, coverUrl, durationMs, isJingle, url: file === undefined ? null : addressOf(file.targetId, file.objectKey) };
        }),
        ...(events.length === 0 ? {} : { desk: await deskOf(events, audio, covers) }),
        voice: files.flatMap((file) => {
          const url = addressOf(file.targetId, file.objectKey);
          return url === null ? [] : [{ atMs: file.atMs, durationMs: file.durationMs, url }];
        }),
      };
    },
  };
}
