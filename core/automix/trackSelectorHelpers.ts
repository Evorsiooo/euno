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

function scoreCamelot(aKey: string | null, bKey: string | null): number | null {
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
    return 0.85;
  }
  return wheelDist === 2 ? 0.5 : 0.25;
}

export function computeFlowScore(
  currentTrack: TrackCandidate | null,
  candidate: TrackCandidate,
): number {
  if (currentTrack === null || candidate.isJingle || currentTrack.isJingle) {
    return 0.5;
  }
  const signals: number[] = [];
  if (
    currentTrack.bpm !== null &&
    candidate.bpm !== null &&
    currentTrack.bpm > 0 &&
    candidate.bpm > 0
  ) {
    const ratio = Math.max(currentTrack.bpm, candidate.bpm) / Math.min(currentTrack.bpm, candidate.bpm);
    signals.push(Math.max(0, 1 - (ratio - 1) / 0.25));
  }
  if (currentTrack.energy !== null && candidate.energy !== null) {
    signals.push(Math.max(0, 1 - Math.abs(currentTrack.energy - candidate.energy) * 1.25));
  }
  const harmonic = scoreCamelot(currentTrack.camelotKey, candidate.camelotKey);
  if (harmonic !== null) {
    signals.push(harmonic);
  }
  if (signals.length === 0) {
    return 0.5;
  }
  const sum = signals.reduce((acc, s) => acc + s, 0);
  return sum / signals.length;
}

export function pickWeighted<T>(
  items: readonly T[],
  getWeight: (item: T) => number,
  rng: () => number,
): T {
  let total = 0;
  const weights = items.map((item) => {
    const w = getWeight(item);
    const safe = Number.isFinite(w) && w > 0 ? w : 0.01;
    total += safe;
    return safe;
  });
  let target = rng() * total;
  for (let i = 0; i < items.length; i += 1) {
    target -= weights[i] ?? 0.01;
    if (target <= 0) {
      return items[i] as T;
    }
  }
  return items[items.length - 1] as T;
}
