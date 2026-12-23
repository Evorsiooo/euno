/**
 * The Auto-DJ `advance` step: keeps a station's timeline filled a little ahead of the clock. Pure: the caller loads the
 * state, the library and the settings, and stores what comes back.
 *
 * An item is fixed once it is on the timeline. When nobody asked for a while and everything on it has ended, the next
 * item starts at the current time; nothing is made up for the quiet stretch.
 */
import { wallClockForMediaMs, type TempoShape } from "../playback/tempo";
import type { ScheduledTimelineItem } from "../playback/types";
import { getTierCapabilities } from "../tiering/deviceTierLadder";
import type { LoudnessLimits } from "./loudness";
import type { PlayHistoryEntry, PlaylistRule, SeparationRules, SequentialCursor, TrackCandidate, TrackSelector } from "./trackSelector";
import { planAutomixTransition, type PreparedTrackCueMeta } from "./transitionPlanner";

/** A library track as the advance step needs it. */
export interface AutoDjTrack extends TrackCandidate {
  readonly cue: PreparedTrackCueMeta;
  readonly mediaUrl: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  /** Jingle Mode: not named in Now playing or History. */
  readonly hidden: boolean;
}

export interface AutoDjItem {
  readonly item: ScheduledTimelineItem;
  readonly cue: PreparedTrackCueMeta;
  /** Where this item's own audio ends, in ms of the track. */
  readonly cueOutMs: number;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly hidden: boolean;
  /** A DJ (or a listener request) put it on the timeline or moved it, so a re-pick leaves it there. */
  readonly queued?: boolean;
  /** The playlist the Auto-DJ picked it from, with what that playlist remembered before the pick. */
  readonly picked?: { readonly playlistId: string; readonly before: PlaylistMemory | null };
}

/** What a playlist remembers between picks. */
export interface PlaylistMemory {
  readonly lastTriggeredTrackCount?: number;
  readonly lastTriggeredUtcMs?: number;
  readonly sequentialCursor?: SequentialCursor;
}

export interface AutoDjState {
  readonly items: readonly AutoDjItem[];
  readonly history: readonly PlayHistoryEntry[];
  readonly nonJinglePlayCount: number;
  readonly playlists: Readonly<Record<string, PlaylistMemory>>;
  /** A live DJ paused the music from this time: nothing on the timeline plays past it until it is resumed. */
  readonly pausedAtUtcMs?: number;
}

export const EMPTY_AUTO_DJ_STATE: AutoDjState = { items: [], history: [], nonJinglePlayCount: 0, playlists: {} };

export interface AutoDjMix {
  readonly crossfadeMs: number;
  readonly minimalMaxCrossfadeMs: number;
  readonly targetLufs: number;
  readonly loudnessLimits: LoudnessLimits;
  readonly minTempoRatio: number;
  readonly maxTempoRatio: number;
  readonly tempoReturnMs: number;
}

export interface AdvanceInput {
  readonly channelId: string;
  readonly nowUtcMs: number;
  /** The timeline is filled until its last item starts this far ahead of now. */
  readonly lookaheadMs: number;
  readonly maxNewItems: number;
  readonly historyLimit: number;
  /** Plays are remembered at least this long, for a selector that looks further back than the repeat windows. */
  readonly keepHistoryMs?: number;
  /** One entry per (track, playlist) pair that may play. */
  readonly tracks: readonly AutoDjTrack[];
  readonly playlists: readonly PlaylistRule[];
  /** The playlist a show on air at this time asks for, or null. */
  readonly showPlaylistAt: (utcMs: number) => string | null;
  /** For each playlist limited to certain hours ("When it plays"), whether it plays at a time. */
  readonly timedPlaylists?: ReadonlyMap<string, (utcMs: number) => boolean>;
  readonly separation: SeparationRules;
  readonly mix: AutoDjMix;
  readonly selector: TrackSelector;
}

/** The items still on air or yet to come. */
export function upcomingItems(state: AutoDjState, nowUtcMs: number): readonly AutoDjItem[] {
  return state.items.filter(({ item }) => item.startUtcMs + item.durationMs > nowUtcMs);
}

/** The item on air now: the latest one that has started and not ended. */
export function onAirItem(state: AutoDjState, nowUtcMs: number): AutoDjItem | null {
  return upcomingItems(state, nowUtcMs).findLast(({ item }) => item.startUtcMs <= nowUtcMs) ?? null;
}

function shapeOf(item: ScheduledTimelineItem): TempoShape {
  return { ratio: item.tempoRatio ?? 1, holdMs: item.tempoHoldMs ?? 0, returnMs: item.tempoReturnMs ?? 0 };
}

const isEveryX = (rule: PlaylistRule): boolean => rule.mode === "once_per_x_songs" || rule.mode === "once_per_x_minutes";

/**
 * The rules for one pick. During a show with its own playlist, that playlist is the whole rotation (in order when it is a
 * sequential one). Otherwise a rotation playlist limited to the current hours takes over from the ones that play all the
 * time. In both cases the "every X" playlists, which carry station IDs, keep playing.
 */
function rulesFor(input: AdvanceInput, memory: AutoDjState["playlists"], utcMs: number): readonly PlaylistRule[] {
  const rules = input.playlists.map((rule) => ({ ...rule, ...memory[rule.playlistId] }));
  const show = rules.find((rule) => rule.playlistId === input.showPlaylistAt(utcMs));
  if (show !== undefined) {
    const rotation: PlaylistRule = { ...show, mode: show.mode === "sequential" ? "sequential" : "general" };
    return [rotation, ...rules.filter((rule) => rule !== show && isEveryX(rule))];
  }
  const timed = input.timedPlaylists;
  const open = rules.filter((rule) => timed?.get(rule.playlistId)?.(utcMs) ?? true);
  const takingOver = open.filter((rule) => (rule.mode === "general" || rule.mode === "sequential") && timed?.has(rule.playlistId) === true);
  if (takingOver.length === 0) return open;
  return open.filter((rule) => takingOver.includes(rule) || isEveryX(rule) || rule.mode === "fallback");
}

export interface Placement {
  readonly startUtcMs: number;
  readonly cueInMs: number;
  readonly tempoRatio: number;
  readonly tempoHoldMs: number;
  readonly tempoReturnMs: number;
}

/** The tracks that may be picked: none from a playlist outside its hours, unless a show on air asks for that playlist. */
function candidatesFor(input: AdvanceInput, utcMs: number): readonly AutoDjTrack[] {
  const show = input.showPlaylistAt(utcMs);
  return input.tracks.filter((track) => track.playlistId === show || (input.timedPlaylists?.get(track.playlistId)?.(utcMs) ?? true));
}

/** Where the next track starts and how, relative to the item before it. */
export function place(previous: AutoDjItem | null, next: Pick<AutoDjTrack, "cue">, input: Pick<AdvanceInput, "nowUtcMs" | "mix">): Placement {
  const fresh = { startUtcMs: input.nowUtcMs, cueInMs: next.cue.cueInMs ?? 0, tempoRatio: 1, tempoHoldMs: 0, tempoReturnMs: 0 };
  if (previous === null) return fresh;
  const end = previous.item.startUtcMs + previous.item.durationMs;
  if (end <= input.nowUtcMs) return fresh;
  const shape = shapeOf(previous.item);
  const fadeAtWallMs = previous.item.durationMs - input.mix.crossfadeMs;
  const plan = planAutomixTransition({
    outgoing: previous.cue,
    incoming: next.cue,
    tierCapabilities: getTierCapabilities("full"),
    targetLufs: input.mix.targetLufs,
    defaultCrossfadeMs: input.mix.crossfadeMs,
    minimalMaxCrossfadeMs: input.mix.minimalMaxCrossfadeMs,
    minTempoRatio: input.mix.minTempoRatio,
    maxTempoRatio: input.mix.maxTempoRatio,
    tempoReturnMs: input.mix.tempoReturnMs,
    loudnessLimits: input.mix.loudnessLimits,
    outgoingStillReturning: shape.ratio !== 1 && fadeAtWallMs < shape.holdMs + shape.returnMs,
  });
  const offset = Math.round(wallClockForMediaMs(shape, plan.outgoingFadeStartMs - previous.item.cueInMs));
  return {
    // Never before the item it follows, and never later than where that item ends.
    startUtcMs: Math.min(end, previous.item.startUtcMs + Math.max(1, offset)),
    cueInMs: plan.incomingCueInMs,
    tempoRatio: plan.incomingTempoRatio,
    tempoHoldMs: plan.tempoHoldMs,
    tempoReturnMs: plan.tempoReturnMs,
  };
}

/** The parts of a track an item is made of. */
export type ItemSource = Pick<AutoDjTrack, "cue" | "durationMs" | "trackId" | "mediaUrl" | "title" | "artist" | "album" | "isJingle" | "hidden">;

export function toItem(track: ItemSource, at: Placement, channelId: string): AutoDjItem {
  const cueOutMs = Math.min(track.cue.cueOutMs ?? track.durationMs, track.durationMs);
  const shape = { ratio: at.tempoRatio, holdMs: at.tempoHoldMs, returnMs: at.tempoReturnMs };
  const durationMs = Math.max(1, Math.round(wallClockForMediaMs(shape, cueOutMs - at.cueInMs)));
  return {
    item: {
      channelId,
      itemId: `${channelId}:${at.startUtcMs}`,
      trackId: track.trackId,
      mediaUrl: track.mediaUrl,
      startUtcMs: at.startUtcMs,
      durationMs,
      cueInMs: at.cueInMs,
      integratedLufs: track.cue.integratedLufs,
      truePeakDb: track.cue.truePeakDb,
      isJingle: track.isJingle,
      ...(at.tempoRatio === 1 ? {} : { tempoRatio: at.tempoRatio, tempoHoldMs: at.tempoHoldMs, tempoReturnMs: at.tempoReturnMs }),
    },
    cue: track.cue,
    cueOutMs,
    title: track.title,
    artist: track.artist,
    album: track.album,
    hidden: track.hidden,
  };
}

/**
 * "Virtual on air": the station counts as having played on while nobody was asking, so the first track after a quiet
 * stretch is joined where it would be by now. Worked out from the stored timeline, with nothing written while idle.
 */
function virtualStart(quietSince: number, nowUtcMs: number, track: AutoDjTrack): number {
  const length = Math.max(1, Math.min(track.cue.cueOutMs ?? track.durationMs, track.durationMs) - (track.cue.cueInMs ?? 0));
  return nowUtcMs - (Math.max(0, nowUtcMs - quietSince) % length);
}

/** Adds one item after the last one, or returns null when no track can play. */
function step(state: AutoDjState, input: AdvanceInput, quietSince: number | null): AutoDjState | null {
  const previous = state.items.at(-1) ?? null;
  const after = previous === null ? input.nowUtcMs : Math.max(input.nowUtcMs, previous.item.startUtcMs + previous.item.durationMs - input.mix.crossfadeMs);
  const playCount = state.nonJinglePlayCount;
  const picked = input.selector.selectNextTrack({
    nowUtcMs: after,
    nonJinglePlayCount: playCount,
    currentTrack: input.tracks.find((track) => track.trackId === previous?.item.trackId) ?? null,
    playlists: rulesFor(input, state.playlists, after),
    candidates: candidatesFor(input, after),
    history: state.history,
    separation: input.separation,
  });
  if (picked === null) return null;
  const track = input.tracks.find((entry) => entry.trackId === picked.track.trackId && entry.playlistId === picked.playlistId)
    ?? input.tracks.find((entry) => entry.trackId === picked.track.trackId);
  if (track === undefined) return null;
  const placed = place(previous, track, input);
  const at = quietSince === null ? placed : { ...placed, startUtcMs: virtualStart(quietSince, input.nowUtcMs, track) };
  const nextCount = playCount + (track.isJingle ? 0 : 1);
  return {
    items: [...state.items, { ...toItem(track, at, input.channelId), picked: { playlistId: picked.playlistId, before: state.playlists[picked.playlistId] ?? null } }],
    history: [...state.history, { trackId: track.trackId, artistKey: track.artistKey, albumKey: track.albumKey, playedAtUtcMs: at.startUtcMs, isJingle: track.isJingle }],
    nonJinglePlayCount: nextCount,
    playlists: {
      ...state.playlists,
      [picked.playlistId]: {
        ...state.playlists[picked.playlistId],
        lastTriggeredTrackCount: nextCount,
        lastTriggeredUtcMs: at.startUtcMs,
        ...(picked.sequentialCursor === undefined ? {} : { sequentialCursor: picked.sequentialCursor }),
      },
    },
  };
}

function needsMore(state: AutoDjState, input: AdvanceInput): boolean {
  const last = state.items.at(-1);
  return last === undefined || last.item.startUtcMs < input.nowUtcMs + input.lookaheadMs;
}

/** Drops finished items and old history. */
function prune(state: AutoDjState, input: AdvanceInput): AutoDjState {
  const window = Math.max(input.separation.trackSeparationMs, input.separation.artistSeparationMs, input.separation.albumSeparationMs, input.keepHistoryMs ?? 0);
  const history = state.history.filter((entry) => entry.playedAtUtcMs >= input.nowUtcMs - window);
  return { ...state, items: upcomingItems(state, input.nowUtcMs), history: history.slice(-Math.max(1, input.historyLimit)) };
}

/** The state with the timeline filled ahead; `added` counts the new items (0 means nothing needs saving). */
export function advanceTimeline(state: AutoDjState, input: AdvanceInput): { readonly state: AutoDjState; readonly added: number } {
  let current = prune(state, input);
  // Where the station stopped being looked at, when everything on the timeline is over.
  const last = state.items.at(-1);
  const quietSince = current.items.length === 0 && last !== undefined ? last.item.startUtcMs + last.item.durationMs : null;
  let added = 0;
  while (added < input.maxNewItems && needsMore(current, input)) {
    const next = step(current, input, added === 0 ? quietSince : null);
    if (next === null) break;
    current = next;
    added += 1;
  }
  return { state: current, added };
}
