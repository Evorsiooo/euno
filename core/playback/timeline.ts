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
import { type ScheduledTimelineItem, type TimelineItem } from "./types";

function toTimelineItem(raw: ScheduledTimelineItem): TimelineItem | null {
  const numbers = [raw.startUtcMs, raw.durationMs, raw.cueInMs];
  const lufsOk = raw.integratedLufs === null || Number.isFinite(raw.integratedLufs);
  const peakOk = raw.truePeakDb === null || Number.isFinite(raw.truePeakDb);
  const valid =
    numbers.every((value) => Number.isFinite(value)) &&
    raw.durationMs > 0 &&
    raw.cueInMs >= 0 &&
    lufsOk &&
    peakOk &&
    raw.itemId.length > 0 &&
    raw.mediaUrl.length > 0;
  if (!valid) {
    return null;
  }
  const start = utcMs(raw.startUtcMs);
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
  };
}

/**
 * Validates a timeline received from the server and sorts it by start time.
 * Items with bad numbers are dropped and counted, never guessed at.
 */
export function parseScheduledTimeline(items: readonly ScheduledTimelineItem[]): {
  readonly items: readonly TimelineItem[];
  readonly rejected: number;
} {
  const parsed: TimelineItem[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const item = toTimelineItem(raw);
    // The fade logic looks items up by id, so a repeated id is dropped.
    if (item !== null && !seen.has(item.itemId)) {
      seen.add(item.itemId);
      parsed.push(item);
    }
  }
  parsed.sort((a, b) => a.startUtcMs - b.startUtcMs || (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0));
  return { items: parsed, rejected: items.length - parsed.length };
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

/** Media position `item` should be at when server time is `utc` (clamped to the item). */
export function expectedPosition(item: TimelineItem, utc: UtcMs): MediaMs {
  const elapsed = Math.min(Math.max(0, utc - item.startUtcMs), item.durationMs);
  return mediaPlus(item.cueInMs, elapsed);
}

/** Overlap between `previous` and `next`, in ms (`0` when there is none). */
export function overlapBetween(previous: TimelineItem, next: TimelineItem): number {
  return Math.max(0, previous.endUtcMs - next.startUtcMs);
}
