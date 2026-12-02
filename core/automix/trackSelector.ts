/**
 * Pluggable Auto-DJ track selection contract and clean-room `BaseTrackSelector`.
 *
 * Supports weighted general rotation, Once-per-X-Songs/Minutes rules,
 * sequential playlists, scheduled overrides, fallback pools, repeat-avoidance
 * with graceful relaxation, jingle separation isolation, and harmonic/BPM/energy
 * flow scoring. Pure ES2023 with optional seeded PRNG for deterministic testing.
 */
import { toSafeIntegerMs } from "../clock/serverClock";
import {
  buildSeparationMaps,
  computeFlowScore,
  createSeededPrng,
  filterWithRelaxation,
  passesSeparation,
  pickWeighted,
  type SeparationMaps,
} from "./trackSelectorHelpers";

/** Supported Auto-DJ playlist rotation modes. */
export type RotationMode =
  | "general"
  | "once_per_x_songs"
  | "once_per_x_minutes"
  | "sequential"
  | "scheduled_override"
  | "fallback";

/** Separation relaxation tier applied when strict repeat rules eliminate all tracks. */
export type SeparationRelaxationLevel =
  | "strict"
  | "relaxed_album"
  | "relaxed_artist"
  | "relaxed_all"
  | "fallback";

/** Candidate track metadata available to the selector. */
export interface TrackCandidate {
  readonly trackId: string;
  readonly playlistId: string;
  /** Canonical artist key (empty string if unknown). */
  readonly artistKey: string;
  /** Canonical album key (empty string if unknown). */
  readonly albumKey: string;
  /** Exact integer track duration in milliseconds (`> 0`). */
  readonly durationMs: number;
  readonly bpm: number | null;
  /** Normalized energy score in `[0, 1]`, or `null`. */
  readonly energy: number | null;
  /** Camelot wheel key (e.g. `"8A"`, `"11B"`), or `null`. */
  readonly camelotKey: string | null;
  /** Positive selection weight for weighted shuffle. */
  readonly weight: number;
  /** Station IDs/bumpers/jingles are excluded from music separation pollution. */
  readonly isJingle: boolean;
  /** Whether the track is prepared and playable on air. */
  readonly isPlayable: boolean;
  /** Optional explicit order index for `"sequential"` playlists. */
  readonly orderIndex?: number;
  /** Optional last-played UTC timestamp (integer ms) when outside recent history. */
  readonly lastPlayedUtcMs?: number | null;
}

/** Playlist rotation configuration and runtime trigger state. */
export interface PlaylistRule {
  readonly playlistId: string;
  readonly mode: RotationMode;
  /** Higher priority playlists take precedence within the same trigger tier. */
  readonly priority: number;
  /** Positive relative weight when competing with equal-priority playlists. */
  readonly weight: number;
  /** Interval in non-jingle tracks for `"once_per_x_songs"`. */
  readonly oncePerSongs?: number;
  /** Interval in minutes for `"once_per_x_minutes"`. */
  readonly oncePerMinutes?: number;
  /** Non-jingle play counter when this playlist last fired. */
  readonly lastTriggeredTrackCount?: number;
  /** UTC timestamp (integer ms) when this playlist last fired. */
  readonly lastTriggeredUtcMs?: number | null;
  /** Cursor index for `"sequential"` rotation. */
  readonly nextSequentialIndex?: number;
  /** Active flag for `"scheduled_override"` playlists. */
  readonly isActiveSchedule?: boolean;
}

/** Historical play entry used for repeat-avoidance checks. */
export interface PlayHistoryEntry {
  readonly trackId: string;
  readonly artistKey: string;
  readonly albumKey: string;
  /** UTC timestamp in integer milliseconds. */
  readonly playedAtUtcMs: number;
  readonly isJingle: boolean;
}

/** Repeat-avoidance separation windows in integer milliseconds. */
export interface SeparationRules {
  readonly trackSeparationMs: number;
  readonly artistSeparationMs: number;
  readonly albumSeparationMs: number;
}

/** Full immutable input context passed to a `TrackSelector`. */
export interface TrackSelectionContext {
  readonly nowUtcMs: number;
  readonly nonJinglePlayCount: number;
  readonly currentTrack: TrackCandidate | null;
  readonly playlists: readonly PlaylistRule[];
  readonly candidates: readonly TrackCandidate[];
  readonly history: readonly PlayHistoryEntry[];
  readonly separation: SeparationRules;
  /** Optional integer PRNG seed for deterministic reproducible selection. */
  readonly seed?: number;
}

/** Selected track and metadata returned by a `TrackSelector`. */
export interface TrackSelectionResult {
  readonly track: TrackCandidate;
  readonly playlistId: string;
  readonly mode: RotationMode;
  readonly relaxationLevel: SeparationRelaxationLevel;
  /** Computed harmonic/BPM/energy compatibility score in `[0, 1]`. */
  readonly flowScore: number;
  /** Updated sequential cursor when `mode === "sequential"`. */
  readonly nextSequentialIndex?: number;
}

/** Pluggable selector contract shared by Base Auto-DJ and optional modules. */
export interface TrackSelector {
  readonly id: string;
  selectNextTrack(context: TrackSelectionContext): TrackSelectionResult | null;
}

function isRuleDue(
  rule: PlaylistRule,
  nowUtcMs: number,
  nonJinglePlayCount: number,
): boolean {
  if (rule.mode === "scheduled_override") {
    return rule.isActiveSchedule === true;
  }
  if (rule.mode === "once_per_x_songs") {
    const interval = rule.oncePerSongs ?? 0;
    return interval > 0 && nonJinglePlayCount - (rule.lastTriggeredTrackCount ?? 0) >= interval;
  }
  if (rule.mode === "once_per_x_minutes") {
    const intervalMin = rule.oncePerMinutes ?? 0;
    if (intervalMin <= 0) {
      return false;
    }
    if (rule.lastTriggeredUtcMs === undefined || rule.lastTriggeredUtcMs === null) {
      return true;
    }
    return nowUtcMs - rule.lastTriggeredUtcMs >= intervalMin * 60_000;
  }
  return rule.mode === "general" || rule.mode === "sequential";
}

function selectActivePlaylist(
  playlists: readonly PlaylistRule[],
  byPlaylist: Map<string, TrackCandidate[]>,
  nowUtcMs: number,
  nonJinglePlayCount: number,
  rng: () => number,
): PlaylistRule | null {
  const withTracks = playlists.filter((p) => (byPlaylist.get(p.playlistId)?.length ?? 0) > 0);
  const tiers: readonly ((p: PlaylistRule) => boolean)[] = [
    (p) => p.mode === "scheduled_override" && isRuleDue(p, nowUtcMs, nonJinglePlayCount),
    (p) => p.mode === "once_per_x_songs" && isRuleDue(p, nowUtcMs, nonJinglePlayCount),
    (p) => p.mode === "once_per_x_minutes" && isRuleDue(p, nowUtcMs, nonJinglePlayCount),
    (p) => p.mode === "general" || p.mode === "sequential",
    (p) => p.mode === "fallback",
  ];

  for (const matchesTier of tiers) {
    const eligible = withTracks.filter(matchesTier);
    if (eligible.length === 0) {
      continue;
    }
    const maxPriority = Math.max(...eligible.map((p) => p.priority));
    const topTier = eligible.filter((p) => p.priority === maxPriority);
    return pickWeighted(topTier, (p) => p.weight, rng);
  }
  return null;
}

function selectSequentialTrack(
  playlist: PlaylistRule,
  pool: readonly TrackCandidate[],
  maps: SeparationMaps,
  separation: SeparationRules,
  nowUtcMs: number,
  currentTrack: TrackCandidate | null,
): TrackSelectionResult {
  const sorted = [...pool].sort(
    (a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0) || a.trackId.localeCompare(b.trackId),
  );
  const len = sorted.length;
  const rawIdx = playlist.nextSequentialIndex ?? 0;
  const startIdx = ((rawIdx % len) + len) % len;
  const levels: readonly SeparationRelaxationLevel[] = [
    "strict",
    "relaxed_album",
    "relaxed_artist",
    "relaxed_all",
  ];

  for (const level of levels) {
    for (let offset = 0; offset < len; offset += 1) {
      const idx = (startIdx + offset) % len;
      const candidate = sorted[idx] as TrackCandidate;
      if (passesSeparation(candidate, maps, separation, nowUtcMs, level)) {
        return {
          track: candidate,
          playlistId: playlist.playlistId,
          mode: playlist.mode,
          relaxationLevel: level,
          flowScore: computeFlowScore(currentTrack, candidate),
          nextSequentialIndex: (idx + 1) % len,
        };
      }
    }
  }

  const fallbackTrack = sorted[startIdx] as TrackCandidate;
  return {
    track: fallbackTrack,
    playlistId: playlist.playlistId,
    mode: playlist.mode,
    relaxationLevel: "relaxed_all",
    flowScore: computeFlowScore(currentTrack, fallbackTrack),
    nextSequentialIndex: (startIdx + 1) % len,
  };
}

/**
 * Clean-room default Auto-DJ `TrackSelector`.
 *
 * Guarantees: never returns `null` when at least one candidate has
 * `isPlayable === true` and `durationMs > 0` (falls back across pools to prevent dead air).
 */
export class BaseTrackSelector implements TrackSelector {
  public readonly id = "base-autodj";

  public selectNextTrack(context: TrackSelectionContext): TrackSelectionResult | null {
    const nowUtcMs = toSafeIntegerMs(context.nowUtcMs, "nowUtcMs");
    const playable = context.candidates.filter((c) => c.isPlayable && c.durationMs > 0);
    if (playable.length === 0) {
      return null;
    }

    const rng = context.seed !== undefined ? createSeededPrng(context.seed) : Math.random;
    const maps = buildSeparationMaps(context.history);
    const byPlaylist = new Map<string, TrackCandidate[]>();
    for (const track of playable) {
      const list = byPlaylist.get(track.playlistId) ?? [];
      list.push(track);
      byPlaylist.set(track.playlistId, list);
    }

    const chosenPlaylist = selectActivePlaylist(
      context.playlists,
      byPlaylist,
      nowUtcMs,
      context.nonJinglePlayCount,
      rng,
    );

    if (chosenPlaylist === null) {
      const { items } = filterWithRelaxation(playable, maps, context.separation, nowUtcMs);
      const track = pickWeighted(
        items,
        (c) => Math.max(0.01, c.weight) * (0.5 + computeFlowScore(context.currentTrack, c)),
        rng,
      );
      return {
        track,
        playlistId: track.playlistId,
        mode: "fallback",
        relaxationLevel: "fallback",
        flowScore: computeFlowScore(context.currentTrack, track),
      };
    }

    const pool = byPlaylist.get(chosenPlaylist.playlistId) ?? playable;
    if (chosenPlaylist.mode === "sequential") {
      return selectSequentialTrack(
        chosenPlaylist,
        pool,
        maps,
        context.separation,
        nowUtcMs,
        context.currentTrack,
      );
    }

    const { items, level } = filterWithRelaxation(pool, maps, context.separation, nowUtcMs);
    const scored = items.map((c) => ({
      track: c,
      flow: computeFlowScore(context.currentTrack, c),
    }));
    const picked = pickWeighted(
      scored,
      (entry) => Math.max(0.01, entry.track.weight) * (0.5 + entry.flow),
      rng,
    );

    return {
      track: picked.track,
      playlistId: chosenPlaylist.playlistId,
      mode: chosenPlaylist.mode,
      relaxationLevel: chosenPlaylist.mode === "fallback" ? "fallback" : level,
      flowScore: picked.flow,
    };
  }
}
