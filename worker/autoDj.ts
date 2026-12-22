import {
  advanceTimeline,
  BaseTrackSelector,
  editTimeline,
  EMPTY_AUTO_DJ_STATE,
  occurrencesBetween,
  onAirAt,
  onAirItem,
  playsAt,
  upcomingItems,
  type AutoDjItem,
  type AutoDjMix,
  type AutoDjState,
  type AutoDjTrack,
  type PlaylistRule,
  type QueueEdit,
} from "../core";
import type { QueueCommand } from "../core/studio/snapshot";
import { SqlAutoDjStore } from "../platform/adapters/autoDj";
import { SqlNowPlayingStore } from "../platform/adapters/nowPlaying";
import { SqlScheduleStore } from "../platform/adapters/schedule";
import type { AutoDjPlaylist, AutoDjStore, AutoDjTrackRow, NowPlayingSnapshot, NowPlayingStore, PlayedTrack, ScheduleStore, StorageTargetId } from "../platform/contracts";
import { defaultsSnapshot } from "../platform/adapters/settings";
import type { SettingsOf } from "../platform/settings";
import type { AppServices } from "./app";
import type { PlayHistory } from "./history";
import type { PictureService } from "./images";
import type { SettingsRuntime } from "./routes/settings";
import type { AutoDjRuntime, PublicTimeline } from "./routes/timeline";

export interface AutoDjDeps {
  readonly store: AutoDjStore;
  readonly schedule: ScheduleStore;
  readonly nowPlaying: NowPlayingStore;
  readonly settings: SettingsRuntime["get"];
  /** The address listeners fetch the audio from, or null when the storage target is gone. */
  readonly mediaUrl: (targetId: StorageTargetId, objectKey: string) => string | null;
  readonly now: () => number;
  /** Notes the tracks just put on the timeline. */
  /** What now comes after a DJ's change, replacing what was noted for that time. */
  readonly requeued?: (channelId: string, afterUtcMs: number, tracks: readonly PlayedTrack[]) => Promise<void>;
  readonly played?: (channelId: string, tracks: readonly PlayedTrack[]) => Promise<void>;
  /** Cover pictures by track id; a track without one is absent. */
  readonly covers?: (trackIds: readonly string[]) => Promise<ReadonlyMap<string, string>>;
}

function parseState(json: string | null): AutoDjState {
  if (json === null) return EMPTY_AUTO_DJ_STATE;
  try {
    const value = JSON.parse(json) as Partial<AutoDjState> | null;
    return value !== null && Array.isArray(value.items) && Array.isArray(value.history)
      ? { items: value.items, history: value.history, nonJinglePlayCount: value.nonJinglePlayCount ?? 0, playlists: value.playlists ?? {} }
      : EMPTY_AUTO_DJ_STATE;
  } catch {
    return EMPTY_AUTO_DJ_STATE;
  }
}

function toTrack(row: AutoDjTrackRow, playlist: AutoDjPlaylist | undefined, mediaUrl: string): AutoDjTrack {
  const hidden = row.isJingle || playlist?.jingleMode === true;
  return {
    trackId: row.id,
    playlistId: row.playlistId,
    artistKey: row.artistKey,
    albumKey: row.albumKey,
    durationMs: row.durationMs,
    bpm: row.bpm,
    energy: row.energy,
    camelotKey: row.camelotKey,
    weight: 1,
    isJingle: hidden,
    isPlayable: true,
    orderIndex: row.position,
    mediaUrl,
    title: row.title,
    artist: row.artist,
    album: row.album,
    hidden,
    cue: {
      trackId: row.id,
      durationMs: row.durationMs,
      bpm: row.bpm,
      beatOffsetMs: null,
      cueInMs: row.cues.startMs,
      cueOutMs: row.cues.endMs,
      introEndMs: row.cues.introMs,
      outroStartMs: row.cues.outroMs,
      integratedLufs: row.integratedLufs,
      truePeakDb: null,
      allowLoopMix: row.allowLoopMix,
      isJingle: hidden,
    },
  };
}

const LIBRARY_RULE: PlaylistRule = { playlistId: "", mode: "general", priority: 0, weight: 1 };

function toRule(playlist: AutoDjPlaylist): PlaylistRule {
  return {
    playlistId: playlist.id,
    mode: playlist.mode,
    priority: 0,
    weight: playlist.weight,
    ...(playlist.mode === "once_per_x_songs" && playlist.interval !== null ? { oncePerSongs: playlist.interval } : {}),
    ...(playlist.mode === "once_per_x_minutes" && playlist.interval !== null ? { oncePerMinutes: playlist.interval } : {}),
  };
}

/** The modes that can carry a station on their own. */
const ROTATION_MODES: readonly string[] = ["general", "sequential", "fallback"];

/**
 * What may play: the enabled playlists' tracks. When none of them can always carry the rotation (there are no
 * playlists, only "every X" ones, or only ones limited to certain hours), the library is the rotation.
 */
async function loadCandidates(deps: AutoDjDeps, state: AutoDjState, maxCandidates: number) {
  const playlists = await deps.store.playlists((await deps.settings("playlists")).maxPlaylists);
  const needsLibrary = !playlists.some((p) => ROTATION_MODES.includes(p.mode) && p.hours === null);
  const perPlaylist = Math.max(5, Math.floor(maxCandidates / Math.max(1, playlists.length)));
  const shuffled = playlists.filter((p) => p.mode !== "sequential").map((p) => p.id);
  const cursors = playlists
    .filter((p) => p.mode === "sequential")
    .map((p) => {
      const cursor = state.playlists[p.id]?.sequentialCursor;
      return { playlistId: p.id, after: cursor === undefined ? null : { position: cursor.orderIndex, trackId: cursor.trackId } };
    });
  const rows = [
    ...(await deps.store.sample(shuffled, perPlaylist)),
    ...(await deps.store.inOrder(cursors, perPlaylist)),
    ...(needsLibrary ? await deps.store.librarySample(maxCandidates) : []),
  ];
  const tracks = rows.flatMap((row) => {
    const url = deps.mediaUrl(row.targetId, row.objectKey);
    return url === null ? [] : [toTrack(row, playlists.find((p) => p.id === row.playlistId), url)];
  });
  return { playlists, tracks, rules: [...playlists.map(toRule), ...(needsLibrary ? [LIBRARY_RULE] : [])] };
}

/** For the playlists limited to certain hours, whether each plays at a time, in the station's time zone. */
async function timedPlaylists(deps: AutoDjDeps, playlists: readonly AutoDjPlaylist[]) {
  const { timeZone } = await deps.settings("station");
  return new Map(playlists.flatMap(({ id, hours }) => (hours === null ? [] : [[id, (utcMs: number) => playsAt(hours, utcMs, timeZone)] as const])));
}

/** Which playlist a show asks for at a time, from the shows stored now. */
async function showPlaylists(deps: AutoDjDeps, fromUtcMs: number, toUtcMs: number): Promise<(utcMs: number) => string | null> {
  const [{ shows }, station, schedule] = await Promise.all([deps.schedule.read(), deps.settings("station"), deps.settings("schedule")]);
  const withPlaylist = new Map(shows.flatMap((show) => (show.playlistId === null ? [] : [[show.id, show.playlistId] as const])));
  if (withPlaylist.size === 0) return () => null;
  const airings = occurrencesBetween(shows, station.timeZone, fromUtcMs, toUtcMs, schedule.maxDurationMinutes);
  return (utcMs) => withPlaylist.get(onAirAt(airings, utcMs)?.showId ?? "") ?? null;
}

function mixOf(transitions: SettingsOf<"transitions">, loudness: SettingsOf<"loudness">): AutoDjMix {
  return {
    crossfadeMs: transitions.crossfadeMs,
    minimalMaxCrossfadeMs: transitions.minimalMaxCrossfadeMs,
    minTempoRatio: transitions.minTempoRatio,
    maxTempoRatio: transitions.maxTempoRatio,
    tempoReturnMs: transitions.tempoReturnMs,
    targetLufs: loudness.targetLufs,
    loudnessLimits: { maxBoostDb: loudness.maxBoostDb, maxCutDb: loudness.maxCutDb, maxTruePeakDb: loudness.maxTruePeakDb },
  };
}

async function extend(deps: AutoDjDeps, channelId: string, state: AutoDjState, now: number): Promise<{ state: AutoDjState; added: number }> {
  const [autoDj, rotation, transitions, loudness] = await Promise.all([
    deps.settings("autoDj"),
    deps.settings("rotation"),
    deps.settings("transitions"),
    deps.settings("loudness"),
  ]);
  const { playlists, tracks, rules } = await loadCandidates(deps, state, autoDj.maxCandidates);
  if (tracks.length === 0) return { state, added: 0 };
  const lookaheadMs = autoDj.lookaheadSeconds * 1_000;
  const longestTrackMs = Math.max(...tracks.map((track) => track.durationMs));
  const showPlaylistAt = await showPlaylists(deps, now, now + lookaheadMs + longestTrackMs);
  return advanceTimeline(state, {
    channelId,
    nowUtcMs: now,
    lookaheadMs,
    maxNewItems: autoDj.maxNewItems,
    historyLimit: autoDj.historyLimit,
    tracks,
    playlists: rules,
    showPlaylistAt,
    timedPlaylists: await timedPlaylists(deps, playlists),
    separation: {
      trackSeparationMs: rotation.trackSeparationMinutes * 60_000,
      artistSeparationMs: rotation.artistSeparationMinutes * 60_000,
      albumSeparationMs: rotation.albumSeparationMinutes * 60_000,
    },
    mix: mixOf(transitions, loudness),
    selector: new BaseTrackSelector(await deps.settings("trackSelection")),
  });
}

function snapshotOf(state: AutoDjState, now: number): NowPlayingSnapshot {
  const current = onAirItem(state, now);
  if (current === null) return { mode: "offline", track: null, voiceLive: false };
  const track = current.hidden
    ? null
    : { title: current.title, artist: current.artist, album: current.album, durationMs: current.item.durationMs, startedAtUtcMs: current.item.startUtcMs };
  return { mode: "auto_dj", track, voiceLive: false };
}

const playedOf = (entry: AutoDjItem): PlayedTrack => ({
  startedAtUtcMs: entry.item.startUtcMs,
  trackId: entry.item.trackId,
  title: entry.title,
  artist: entry.artist,
  durationMs: entry.item.durationMs,
  isJingle: entry.hidden,
  djName: null,
});

/** The items the refill just added, as history entries. */
function addedSince(before: AutoDjState, after: AutoDjState): readonly PlayedTrack[] {
  const lastStart = before.items.at(-1)?.item.startUtcMs ?? -1;
  return after.items.filter((entry) => entry.item.startUtcMs > lastStart).map(playedOf);
}

/** Writes the now-playing row when what is on air changed. A live show's row belongs to the studio and is left alone. */
async function publish(deps: AutoDjDeps, channelId: string, state: AutoDjState, now: number): Promise<void> {
  // The Auto-DJ never ran on this channel, so it has nothing to say about it.
  if (state.items.length === 0) return;
  const stored = await deps.nowPlaying.read(channelId);
  if (stored?.snapshot.mode === "live") return;
  const next = snapshotOf(state, now);
  if (stored !== null && JSON.stringify(withoutCover(stored.snapshot)) === JSON.stringify(next)) return;
  await deps.nowPlaying.write(channelId, await withCover(deps, state, next, now), now);
}

/** The cover is looked up only when the track changes, so it is left out of the "did it change" question. */
function withoutCover(snapshot: NowPlayingSnapshot): NowPlayingSnapshot {
  if (snapshot.track === null) return snapshot;
  const { title, artist, album, durationMs, startedAtUtcMs } = snapshot.track;
  return { mode: snapshot.mode, track: { title, artist, album, durationMs, startedAtUtcMs }, voiceLive: snapshot.voiceLive };
}

async function withCover(deps: AutoDjDeps, state: AutoDjState, snapshot: NowPlayingSnapshot, now: number): Promise<NowPlayingSnapshot> {
  const trackId = onAirItem(state, now)?.item.trackId;
  if (snapshot.track === null || trackId === undefined) return snapshot;
  // A missing picture never stops the music.
  const coverUrl = (await deps.covers?.([trackId]).catch(() => undefined))?.get(trackId);
  return coverUrl === undefined ? snapshot : { ...snapshot, track: { ...snapshot.track, coverUrl } };
}

export function makeAutoDjRuntime(deps: AutoDjDeps): AutoDjRuntime {
  /** Brings the channel's timeline up to date and returns it. Writes only when something changed. */
  const tick = async (channelId: string): Promise<{ state: AutoDjState; now: number }> => {
    const now = deps.now();
    const stored = await deps.store.read(channelId);
    let state = parseState(stored.stateJson);
    const { refillSeconds } = await deps.settings("autoDj");
    const last = state.items.at(-1);
    const low = last === undefined || last.item.startUtcMs < now + refillSeconds * 1_000;
    // An unknown channel name from a visitor must never create a row.
    try {
      if (low && (channelId === "default" || (await deps.store.channelExists(channelId)))) {
        const next = await extend(deps, channelId, state, now);
        if (next.added > 0) {
          const saved = await deps.store.save(channelId, JSON.stringify(next.state), stored.revision, now);
          // Another request got there first: its timeline is the one every listener must get.
          if (saved) await deps.played?.(channelId, addedSince(state, next.state));
          state = saved ? next.state : parseState((await deps.store.read(channelId)).stateJson);
        }
      }
      await publish(deps, channelId, state, now);
    } catch (error) {
      // What is already stored is still good to play; the next request tries again.
      console.error("auto-dj refill failed", error);
    }
    return { state, now };
  };

  /** The change a command asks for, with the added track looked up. `null`: the track has gone. */
  const editOf = async (command: QueueCommand): Promise<QueueEdit | null> => {
    if (command.type === "autodj.skip") return { type: "skip" };
    if (command.type === "autodj.move") return { type: "move", ...command.payload };
    if (command.type === "autodj.remove") return { type: "remove", ...command.payload };
    const row = await deps.store.track(command.payload.trackId);
    const url = row === null ? null : deps.mediaUrl(row.targetId, row.objectKey);
    return row === null || url === null ? null : { type: "add", track: toTrack(row, undefined, url), position: command.payload.position };
  };

  /** Changes the timeline as a DJ asked. Another writer getting there first means reading again, a few times. */
  const change = async (channelId: string, command: QueueCommand, delayMs: number): Promise<void> => {
    const edit = await editOf(command);
    if (edit === null) return;
    const [{ commandSaveAttempts }, transitions, loudness] = await Promise.all([
      deps.settings("studioProtocol"),
      deps.settings("transitions"),
      deps.settings("loudness"),
    ]);
    const mix = mixOf(transitions, loudness);
    for (let attempt = 0; attempt < commandSaveAttempts; attempt += 1) {
      // Fills the timeline first, so a skip always has something to go to.
      await tick(channelId);
      const now = deps.now();
      const stored = await deps.store.read(channelId);
      const next = editTimeline(parseState(stored.stateJson), edit, { channelId, nowUtcMs: now, delayMs, mix });
      if (next === null) return;
      if (await deps.store.save(channelId, JSON.stringify(next), stored.revision, now)) {
        // The history noted the old plan for what had not started yet.
        await deps.requeued?.(channelId, now, next.items.filter((entry) => entry.item.startUtcMs > now).map(playedOf));
        await tick(channelId);
        return;
      }
    }
    throw new Error("the queue kept changing");
  };

  return {
    change,
    async timeline(channelId): Promise<PublicTimeline> {
      const { state, now } = await tick(channelId);
      const upcoming = upcomingItems(state, now);
      const shown = upcoming.filter((entry) => !entry.hidden);
      // A missing picture never stops the music: listeners get the text without it.
      const covers = await deps.covers?.(shown.map((entry) => entry.item.trackId)).catch(() => undefined);
      const tracks = Object.fromEntries(
        shown.map((entry) => [entry.item.trackId, { title: entry.title, artist: entry.artist, album: entry.album, coverUrl: covers?.get(entry.item.trackId) ?? null }]),
      );
      return { serverTimeUtcMs: now, items: upcoming.map((entry) => entry.item), tracks };
    },
    async refresh(channelId) {
      await tick(channelId);
    },
  };
}

/** Wires the Auto-DJ to the app's own database, settings and storage. */
export function createAutoDjRuntime(services: AppServices, pictures: PictureService | null, history: Pick<PlayHistory, "record" | "replaceAfter">): AutoDjRuntime {
  const db = services.usage.database;
  return makeAutoDjRuntime({
    store: new SqlAutoDjStore(db),
    schedule: new SqlScheduleStore(db),
    nowPlaying: new SqlNowPlayingStore(db),
    settings: async (key) => {
      try {
        if (services.settings) return await services.settings.get(key);
      } catch (error) {
        console.error("auto-dj settings read failed", error);
      }
      return defaultsSnapshot()[key];
    },
    mediaUrl: (targetId, objectKey) => {
      try {
        return services.storage?.getPublicUrl(targetId, objectKey) ?? null;
      } catch {
        return null;
      }
    },
    played: (channelId, tracks) => history.record(channelId, tracks),
    requeued: (channelId, afterUtcMs, tracks) => history.replaceAfter(channelId, afterUtcMs, tracks),
    covers: async (trackIds) => (await pictures?.urls("track_cover", trackIds)) ?? new Map(),
    now: () => Date.now(),
  });
}
