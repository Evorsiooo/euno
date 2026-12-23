import { logError } from "./http/log";
import {
  advanceTimeline,
  BaseTrackSelector,
  EMPTY_AUTO_DJ_STATE,
  occurrencesBetween,
  onAirAt,
  playsAt,
  playableItems,
  upcomingItems,
  type AutoDjItem,
  type AutoDjMix,
  type AutoDjState,
  type AutoDjTrack,
  type PlaylistRule,
  type TrackSelector,
} from "../core";
import { SqlAutoDjStore } from "../platform/adapters/autoDj";
import { SqlNowPlayingStore } from "../platform/adapters/nowPlaying";
import { SqlScheduleStore } from "../platform/adapters/schedule";
import type { AutoDjPlaylist, AutoDjStore, AutoDjTrackRow, NowPlayingStore, PlayedTrack, ScheduleStore, StorageTargetId } from "../platform/contracts";
import { defaultsSnapshot } from "../platform/adapters/settings";
import type { SettingsOf } from "../platform/settings";
import type { AutoDjAdjustment, AutoDjFill } from "../modules/serverTypes";
import type { AppServices } from "./app";
import { publish } from "./autoDjNowPlaying";
import type { PlayHistory } from "./history";
import type { PictureService } from "./images";
import type { SettingsRuntime } from "./routes/settings";
import { djQueue, endStalePause } from "./autoDjQueue";
import type { AutoDjRuntime, PublicTimeline } from "./routes/timeline";

export interface AutoDjDeps {
  readonly store: AutoDjStore;
  readonly schedule: ScheduleStore;
  readonly nowPlaying: NowPlayingStore;
  readonly settings: SettingsRuntime["get"];
  /** The address listeners fetch the audio from, or null when the storage target is gone. */
  readonly mediaUrl: (targetId: StorageTargetId, objectKey: string) => string | null;
  /** Waits until `mediaUrl` knows these storages. */
  readonly mediaReady?: (targetIds: readonly StorageTargetId[]) => Promise<void>;
  readonly now: () => number;
  /** Notes the tracks just put on the timeline. */
  /** What now comes after a DJ's change, replacing what was noted for that time. */
  readonly requeued?: (channelId: string, afterUtcMs: number, tracks: readonly PlayedTrack[]) => Promise<void>;
  /** False while another request has just refilled, so that many listeners do not all compute the same refill. */
  readonly mayRefill?: (channelId: string, gapSeconds: number) => Promise<boolean>;
  /** Whether a live show is on. Without it, a pause stays until a DJ ends it. */
  readonly live?: (channelId: string) => Promise<boolean>;
  readonly played?: (channelId: string, tracks: readonly PlayedTrack[]) => Promise<void>;
  /** How the switched-on modules change what gets picked. */
  readonly adjustments?: (fill: AutoDjFill) => Promise<readonly AutoDjAdjustment[]>;
  /** Cover pictures by track id; a track without one is absent. */
  readonly covers?: (trackIds: readonly string[]) => Promise<ReadonlyMap<string, string>>;
}

function parseState(json: string | null): AutoDjState {
  if (json === null) return EMPTY_AUTO_DJ_STATE;
  try {
    const value = JSON.parse(json) as Partial<AutoDjState> | null;
    return value !== null && Array.isArray(value.items) && Array.isArray(value.history)
      ? {
          items: value.items,
          history: value.history,
          nonJinglePlayCount: value.nonJinglePlayCount ?? 0,
          playlists: value.playlists ?? {},
          ...(typeof value.pausedAtUtcMs === "number" ? { pausedAtUtcMs: value.pausedAtUtcMs } : {}),
        }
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
      beatOffsetMs: row.beatOffsetMs,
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
  await deps.mediaReady?.(rows.map((row) => row.targetId));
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
async function showPlaylists(deps: AutoDjDeps, channelId: string, fromUtcMs: number, toUtcMs: number): Promise<(utcMs: number) => string | null> {
  const [{ shows }, station, schedule] = await Promise.all([deps.schedule.read(channelId), deps.settings("station"), deps.settings("schedule")]);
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
  const showPlaylistAt = await showPlaylists(deps, channelId, now, now + lookaheadMs + longestTrackMs);
  const adjustments = (await deps.adjustments?.({ nowUtcMs: now, trackIds: tracks.map((track) => track.trackId) })) ?? [];
  const base: TrackSelector = new BaseTrackSelector(await deps.settings("trackSelection"));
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
    selector: adjustments.reduce((selector, adjustment) => adjustment.wrap(selector), base),
    keepHistoryMs: Math.max(0, ...adjustments.map((adjustment) => adjustment.historyMs ?? 0)),
  });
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

/**
 * Whether this request computes a refill: the timeline is low, nobody paused it, the channel exists (a visitor's made-up
 * name must never create a row) and nobody else has just refilled. A station with nothing left to play never waits.
 */
async function turnToRefill(deps: AutoDjDeps, channelId: string, state: AutoDjState, now: number, atOnce: boolean): Promise<boolean> {
  const { refillSeconds, refillGapSeconds } = await deps.settings("autoDj");
  const last = state.items.at(-1);
  if (state.pausedAtUtcMs !== undefined || (!atOnce && last !== undefined && last.item.startUtcMs >= now + refillSeconds * 1_000)) return false;
  if (channelId !== "default" && !(await deps.store.channelExists(channelId))) return false;
  if (atOnce || refillGapSeconds === 0 || last === undefined || last.item.startUtcMs + last.item.durationMs <= now) return true;
  return (await deps.mayRefill?.(channelId, refillGapSeconds)) !== false;
}

export function makeAutoDjRuntime(deps: AutoDjDeps): AutoDjRuntime {
  /** Brings the channel's timeline up to date and returns it. Writes only when something changed. */
  const tick = async (channelId: string, atOnce = false): Promise<{ state: AutoDjState; now: number }> => {
    const now = deps.now();
    const stored = await deps.store.read(channelId);
    let state = parseState(stored.stateJson);
    let revision = stored.revision;
    if (await endStalePause(deps, { mixOf, parseState }, channelId, state)) {
      const resumed = await deps.store.read(channelId);
      state = parseState(resumed.stateJson);
      revision = resumed.revision;
    }
    try {
      if (await turnToRefill(deps, channelId, state, now, atOnce)) {
        const next = await extend(deps, channelId, state, now);
        if (next.added > 0) {
          const saved = await deps.store.save(channelId, JSON.stringify(next.state), revision, now);
          // Another request got there first: its timeline is the one every listener must get.
          if (saved) await deps.played?.(channelId, addedSince(state, next.state));
          state = saved ? next.state : parseState((await deps.store.read(channelId)).stateJson);
        }
      }
      await publish(deps, channelId, state, now);
    } catch (error) {
      // What is already stored is still good to play; the next request tries again.
      logError("auto_dj_refill_error", error);
    }
    return { state, now };
  };

  return {
    ...djQueue(deps, tick, { toTrack, mixOf, parseState, playedOf }),
    async timeline(channelId): Promise<PublicTimeline> {
      const { state, now } = await tick(channelId);
      const upcoming = upcomingItems({ ...state, items: playableItems(state) }, now);
      const shown = upcoming.filter((entry) => !entry.hidden);
      // A missing picture never stops the music: listeners get the text without it.
      const covers = await deps.covers?.(shown.map((entry) => entry.item.trackId)).catch(() => undefined);
      const tracks = Object.fromEntries(
        shown.map((entry) => [entry.item.trackId, { title: entry.title, artist: entry.artist, album: entry.album, coverUrl: covers?.get(entry.item.trackId) ?? null }]),
      );
      return { serverTimeUtcMs: now, ...(state.pausedAtUtcMs === undefined ? {} : { paused: true }), items: upcoming.map((entry) => entry.item), tracks };
    },
    async refresh(channelId) {
      await tick(channelId);
    },
  };
}

/** Wires the Auto-DJ to the app's own database, settings and storage. */
export function createAutoDjRuntime(
  services: AppServices,
  pictures: PictureService | null,
  history: Pick<PlayHistory, "record" | "replaceAfter">,
  adjustments?: AutoDjDeps["adjustments"],
): AutoDjRuntime {
  const db = services.usage.database;
  return makeAutoDjRuntime({
    ...(adjustments === undefined ? {} : { adjustments }),
    store: new SqlAutoDjStore(db),
    schedule: new SqlScheduleStore(db),
    nowPlaying: new SqlNowPlayingStore(db),
    settings: async (key) => {
      try {
        if (services.settings) return await services.settings.get(key);
      } catch (error) {
        logError("auto_dj_settings_error", error);
      }
      return defaultsSnapshot()[key];
    },
    mediaReady: async (targetIds) => services.storage?.refresh?.(targetIds),
    mediaUrl: (targetId, objectKey) => {
      try {
        return services.storage?.getPublicUrl(targetId, objectKey) ?? null;
      } catch {
        return null;
      }
    },
    mayRefill: async (channelId, gapSeconds) =>
      (await services.coordinator.checkAndIncrementRateLimit({ key: `autodj-refill:${channelId}`, maxRequests: 1, windowSeconds: gapSeconds })).allowed,
    played: (channelId, tracks) => history.record(channelId, tracks),
    requeued: (channelId, afterUtcMs, tracks) => history.replaceAfter(channelId, afterUtcMs, tracks),
    live: async (channelId) => {
      try {
        const show = await services.studioSessions?.sync(channelId);
        return show?.status === "ok" && show.live;
      } catch {
        // Not knowing is no reason to end a DJ's pause.
        return true;
      }
    },
    covers: async (trackIds) => (await pictures?.urls("track_cover", trackIds)) ?? new Map(),
    now: () => Date.now(),
  });
}
