/**
 * Timeline helpers: validation at the edge of `core/`, and lookups by time.
 *
 * Timeline rules (the contract with the server that builds it):
 * - Items are ordered by `startUtcMs`. An item's audio starts at `startUtcMs`
 *   at media position `cueInMs`.
 * - An item ends at `startUtcMs + durationMs`. If that is later than the next
 *   item's start, the gap is the crossfade overlap and the item keeps playing
 *   underneath the next one until it ends.
 */
import { mediaPlus, mediaMs, utcMs, type MediaMs, type UtcMs } from "../clock/time";
import { MAX_BEATMATCH_TEMPO_RATIO, MIN_BEATMATCH_TEMPO_RATIO } from "../automix/tempoRatio";
import { mediaAdvanceMs, rateAt, type TempoShape } from "./tempo";
import { type ScheduledTimelineItem, type TimelineItem } from "./types";

/** Station limits for the tempo ratio the server may send. Anything outside plays untouched. */
export interface TempoLimits {
  readonly min?: number;
  readonly max?: number;
}

function hasValidTempo(raw: ScheduledTimelineItem): boolean {
  return (raw.tempoRatio ?? 1) > 0 && (raw.tempoReturnMs ?? 0) >= 0 && (raw.tempoHoldMs ?? 0) >= 0 && Number.isFinite(raw.tempoHoldMs ?? 0);
}

function hasValidNumbers(raw: ScheduledTimelineItem): boolean {
  const numbers = [raw.startUtcMs, raw.durationMs, raw.cueInMs, raw.tempoRatio ?? 1, raw.tempoReturnMs ?? 0];
  const lufsOk = raw.integratedLufs === null || Number.isFinite(raw.integratedLufs);
  const peakOk = raw.truePeakDb === null || Number.isFinite(raw.truePeakDb);
  return numbers.every((value) => Number.isFinite(value)) && raw.durationMs > 0 && raw.cueInMs >= 0 && lufsOk && peakOk && hasValidTempo(raw);
}

/** The tempo plan to use: the one sent, or none for a jingle or a ratio outside the station's range. */
function tempoOf(raw: ScheduledTimelineItem, limits: TempoLimits): { readonly ratio: number; readonly returnMs: number } {
  const ratio = raw.tempoRatio ?? 1;
  const inRange = ratio >= (limits.min ?? MIN_BEATMATCH_TEMPO_RATIO) && ratio <= (limits.max ?? MAX_BEATMATCH_TEMPO_RATIO);
  return inRange && !raw.isJingle ? { ratio, returnMs: Math.round(raw.tempoReturnMs ?? 0) } : { ratio: 1, returnMs: 0 };
}

function toTimelineItem(raw: ScheduledTimelineItem, limits: TempoLimits): TimelineItem | null {
  if (!hasValidNumbers(raw) || raw.itemId.length === 0 || raw.mediaUrl.length === 0) {
    return null;
  }
  const start = utcMs(raw.startUtcMs);
  const tempo = tempoOf(raw, limits);
  return {
    channelId: raw.channelId,
    itemId: raw.itemId,
    trackId: raw.trackId,
    mediaUrl: raw.mediaUrl,
    startUtcMs: start,
    endUtcMs: (start + Math.round(raw.durationMs)) as UtcMs,
    durationMs: Math.round(raw.durationMs),
    cueInMs: mediaMs(raw.cueInMs),
    integratedLufs: raw.integratedLufs,
    truePeakDb: raw.truePeakDb,
    isJingle: raw.isJingle,
    tempoRatio: tempo.ratio,
    // `-1` means not sent: it is taken from the previous item once the list is sorted.
    tempoHoldMs: raw.tempoHoldMs === undefined ? -1 : Math.min(Math.round(raw.tempoHoldMs), Math.round(raw.durationMs)),
    tempoReturnMs: tempo.returnMs,
  };
}

/** The hold is the overlap with the previous item, which is only known once the list is sorted. */
function withTempoHold(sorted: readonly TimelineItem[]): TimelineItem[] {
  return sorted.map((item, index) => {
    if (item.tempoRatio === 1) {
      return { ...item, tempoHoldMs: 0 };
    }
    const previous = sorted[index - 1];
    const derived = previous === undefined ? 0 : Math.min(item.durationMs, Math.max(0, previous.endUtcMs - item.startUtcMs));
    const overlap = item.tempoHoldMs >= 0 ? item.tempoHoldMs : derived;
    // Without an overlap there is nothing to match against, so the item plays at its own speed.
    return overlap === 0 ? { ...item, tempoRatio: 1, tempoHoldMs: 0, tempoReturnMs: 0 } : { ...item, tempoHoldMs: overlap };
  });
}

/**
 * Validates a timeline received from the server and sorts it by start time.
 * Items with bad numbers are dropped and counted, never guessed at.
 */
export function parseScheduledTimeline(items: readonly ScheduledTimelineItem[], tempoLimits: TempoLimits = {}): {
  readonly items: readonly TimelineItem[];
  readonly rejected: number;
} {
  const parsed: TimelineItem[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const item = toTimelineItem(raw, tempoLimits);
    // The fade logic looks items up by id, so a repeated id is dropped.
    if (item !== null && !seen.has(item.itemId)) {
      seen.add(item.itemId);
      parsed.push(item);
    }
  }
  parsed.sort((a, b) => a.startUtcMs - b.startUtcMs || (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0));
  return { items: withTempoHold(parsed), rejected: items.length - parsed.length };
}

/** The item that should be on air at `utc`: the latest one that has started and not yet ended. */
export function itemAt(timeline: readonly TimelineItem[], utc: UtcMs): TimelineItem | null {
  let found: TimelineItem | null = null;
  for (const item of timeline) {
    if (item.startUtcMs > utc) {
      break;
    }
    if (utc < item.endUtcMs) {
      found = item;
    }
  }
  return found;
}

/** The first item that starts after `item`. */
export function itemAfter(timeline: readonly TimelineItem[], item: TimelineItem): TimelineItem | null {
  const index = timeline.findIndex((entry) => entry.itemId === item.itemId);
  return index >= 0 ? (timeline[index + 1] ?? null) : null;
}

/** Looks an item up by id. */
export function itemById(timeline: readonly TimelineItem[], itemId: string): TimelineItem | null {
  return timeline.find((entry) => entry.itemId === itemId) ?? null;
}

/** The item's speed plan, in the shape the tempo math uses. */
export function tempoShapeOf(item: TimelineItem): TempoShape {
  return { ratio: item.tempoRatio, holdMs: item.tempoHoldMs, returnMs: item.tempoReturnMs };
}

/** The rate `item` is planned to play at when server time is `utc`. */
export function plannedRate(item: TimelineItem, utc: UtcMs): number {
  return rateAt(tempoShapeOf(item), utc - item.startUtcMs);
}

/** Server time at which `item` is back to rate 1 for good (its start when it is not tempo matched). */
export function tempoEndUtcMs(item: TimelineItem): UtcMs {
  return (item.startUtcMs + (item.tempoRatio === 1 ? 0 : item.tempoHoldMs + item.tempoReturnMs)) as UtcMs;
}

/** Media position `item` should be at when server time is `utc` (clamped to the item). Follows the planned rate. */
export function expectedPosition(item: TimelineItem, utc: UtcMs): MediaMs {
  const elapsed = Math.min(Math.max(0, utc - item.startUtcMs), item.durationMs);
  return mediaPlus(item.cueInMs, Math.round(mediaAdvanceMs(tempoShapeOf(item), elapsed)));
}

/** Overlap between `previous` and `next`, in ms (`0` when there is none). */
export function overlapBetween(previous: TimelineItem, next: TimelineItem): number {
  return Math.max(0, previous.endUtcMs - next.startUtcMs);
}
