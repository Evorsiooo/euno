/**
 * Internal separation, harmonic/BPM/energy flow scoring, and weighted-pick
 * helpers for {@link BaseTrackSelector}.
 */
import { toSafeIntegerMs } from "../clock/serverClock";
import {
  type PlayHistoryEntry,
  type SeparationRelaxationLevel,
  type SeparationRules,
  type TrackCandidate,
} from "./trackSelector";

export interface SeparationMaps {
  readonly trackMs: Map<string, number>;
  readonly artistMs: Map<string, number>;
  readonly albumMs: Map<string, number>;
  readonly jingleTrackMs: Map<string, number>;
}

/** Creates a deterministic Mulberry32 PRNG yielding floats in `[0, 1)`. */
export function createSeededPrng(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function recordMaxTimestamp(map: Map<string, number>, key: string, ts: number): void {
  if (key === "") {
    return;
  }
  const prev = map.get(key);
  if (prev === undefined || ts > prev) {
    map.set(key, ts);
  }
}

export function buildSeparationMaps(history: readonly PlayHistoryEntry[]): SeparationMaps {
  const trackMs = new Map<string, number>();
  const artistMs = new Map<string, number>();
  const albumMs = new Map<string, number>();
  const jingleTrackMs = new Map<string, number>();

  for (const entry of history) {
    const ts = toSafeIntegerMs(entry.playedAtUtcMs, "playedAtUtcMs");
    if (entry.isJingle) {
      recordMaxTimestamp(jingleTrackMs, entry.trackId, ts);
      continue;
    }
    recordMaxTimestamp(trackMs, entry.trackId, ts);
    recordMaxTimestamp(artistMs, entry.artistKey, ts);
    recordMaxTimestamp(albumMs, entry.albumKey, ts);
  }

  return { trackMs, artistMs, albumMs, jingleTrackMs };
}

function isWindowClear(
  lastPlayedMs: number | undefined | null,
  nowUtcMs: number,
  windowMs: number,
): boolean {
  if (lastPlayedMs === undefined || lastPlayedMs === null || windowMs <= 0) {
    return true;
  }
  return nowUtcMs - lastPlayedMs >= windowMs;
}

export function passesSeparation(
  candidate: TrackCandidate,
  maps: SeparationMaps,
  separation: SeparationRules,
  nowUtcMs: number,
  level: SeparationRelaxationLevel,
): boolean {
  if (level === "relaxed_all" || level === "fallback") {
    return true;
  }
  if (candidate.isJingle) {
    const lastJingle = maps.jingleTrackMs.get(candidate.trackId);
    return isWindowClear(lastJingle, nowUtcMs, separation.trackSeparationMs);
  }

  const lastTrack = Math.max(
    maps.trackMs.get(candidate.trackId) ?? Number.NEGATIVE_INFINITY,
    candidate.lastPlayedUtcMs ?? Number.NEGATIVE_INFINITY,
  );
  if (
    Number.isFinite(lastTrack) &&
    !isWindowClear(lastTrack, nowUtcMs, separation.trackSeparationMs)
  ) {
    return false;
  }
  if (level === "relaxed_artist") {
    return true;
  }
  if (!isWindowClear(maps.artistMs.get(candidate.artistKey), nowUtcMs, separation.artistSeparationMs)) {
    return false;
  }
  if (level === "relaxed_album") {
    return true;
  }
  return isWindowClear(maps.albumMs.get(candidate.albumKey), nowUtcMs, separation.albumSeparationMs);
}

export function filterWithRelaxation(
  candidates: readonly TrackCandidate[],
  maps: SeparationMaps,
  separation: SeparationRules,
  nowUtcMs: number,
): { readonly items: readonly TrackCandidate[]; readonly level: SeparationRelaxationLevel } {
  const levels: readonly SeparationRelaxationLevel[] = [
    "strict",
    "relaxed_album",
    "relaxed_artist",
    "relaxed_all",
  ];
  for (const level of levels) {
    const filtered = candidates.filter((c) => passesSeparation(c, maps, separation, nowUtcMs, level));
    if (filtered.length > 0) {
      return { items: filtered, level };
    }
  }
  return { items: candidates, level: "relaxed_all" };
}

function parseCamelot(key: string | null): { readonly num: number; readonly letter: "A" | "B" } | null {
  if (key === null) {
    return null;
  }
  const match = /^(1[0-2]|[1-9])([AB])$/i.exec(key.trim());
  if (match === null || match[1] === undefined || match[2] === undefined) {
    return null;
  }
  return { num: Number.parseInt(match[1], 10), letter: match[2].toUpperCase() as "A" | "B" };
}

/**
 * Tuning for how the Auto-DJ weighs candidate tracks. UNVALIDATED starting values:
 * they are guesses, not measured against listener behaviour, so a station can change them.
 */
export interface TrackSelectionTuning {
  /** Lowest weight a track or playlist can have, so none is ever impossible to pick (also the fallback for a bad weight). */
  readonly weightFloor: number;
  /** Flow score added to the base of 1 weight multiplier: weight = floor-clamped weight x (flowBase + flow). */
  readonly flowBase: number;
  /** Flow score used when nothing can be compared (first track, jingles, no analysis). */
  readonly flowNeutral: number;
  /** Tempo ratio span over which the tempo signal falls from 1 to 0 (0.25 = a 25% gap scores 0). */
  readonly bpmRatioSpan: number;
  /** How hard an energy gap counts against a pair (the gap is multiplied by this). */
  readonly energyGapFactor: number;
  /** Key score for same-number or relative keys one step apart. */
  readonly keyCloseScore: number;
  /** Key score for keys two steps apart on the wheel. */
  readonly keyNearScore: number;
  /** Key score for keys further apart. */
  readonly keyFarScore: number;
}

export const DEFAULT_TRACK_SELECTION_TUNING: TrackSelectionTuning = {
  weightFloor: 0.01,
  flowBase: 0.5,
  flowNeutral: 0.5,
  bpmRatioSpan: 0.25,
  energyGapFactor: 1.25,
  keyCloseScore: 0.85,
  keyNearScore: 0.5,
  keyFarScore: 0.25,
};

function scoreCamelot(aKey: string | null, bKey: string | null, tuning: TrackSelectionTuning): number | null {
  const a = parseCamelot(aKey);
  const b = parseCamelot(bKey);
  if (a === null || b === null) {
    return null;
  }
  const rawDiff = Math.abs(a.num - b.num);
  const wheelDist = Math.min(rawDiff, 12 - rawDiff);
  if (wheelDist === 0 && a.letter === b.letter) {
    return 1.0;
  }
  if ((wheelDist <= 1 && a.letter === b.letter) || (wheelDist === 0 && a.letter !== b.letter)) {
    return tuning.keyCloseScore;
  }
  return wheelDist === 2 ? tuning.keyNearScore : tuning.keyFarScore;
}

function tempoSignal(a: TrackCandidate, b: TrackCandidate, tuning: TrackSelectionTuning): number | null {
  if (a.bpm === null || b.bpm === null || a.bpm <= 0 || b.bpm <= 0) {
    return null;
  }
  const ratio = Math.max(a.bpm, b.bpm) / Math.min(a.bpm, b.bpm);
  return Math.max(0, 1 - (ratio - 1) / tuning.bpmRatioSpan);
}

function energySignal(a: TrackCandidate, b: TrackCandidate, tuning: TrackSelectionTuning): number | null {
  if (a.energy === null || b.energy === null) {
    return null;
  }
  return Math.max(0, 1 - Math.abs(a.energy - b.energy) * tuning.energyGapFactor);
}

export function computeFlowScore(
  currentTrack: TrackCandidate | null,
  candidate: TrackCandidate,
  tuning: TrackSelectionTuning = DEFAULT_TRACK_SELECTION_TUNING,
): number {
  if (currentTrack === null || candidate.isJingle || currentTrack.isJingle) {
    return tuning.flowNeutral;
  }
  const signals = [
    tempoSignal(currentTrack, candidate, tuning),
    energySignal(currentTrack, candidate, tuning),
    scoreCamelot(currentTrack.camelotKey, candidate.camelotKey, tuning),
  ].filter((signal): signal is number => signal !== null);
  if (signals.length === 0) {
    return tuning.flowNeutral;
  }
  return signals.reduce((acc, s) => acc + s, 0) / signals.length;
}

export function pickWeighted<T>(
  items: readonly T[],
  getWeight: (item: T) => number,
  rng: () => number,
  weightFloor: number = DEFAULT_TRACK_SELECTION_TUNING.weightFloor,
): T {
  let total = 0;
  const weights = items.map((item) => {
    const w = getWeight(item);
    const safe = Number.isFinite(w) && w > 0 ? w : weightFloor;
    total += safe;
    return safe;
  });
  let target = rng() * total;
  for (let i = 0; i < items.length; i += 1) {
    target -= weights[i] ?? weightFloor;
    if (target <= 0) {
      return items[i] as T;
    }
  }
  return items[items.length - 1] as T;
}
