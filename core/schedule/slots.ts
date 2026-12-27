import { occurrencesBetween, type ShowRule } from "./rules";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

export interface SlotRules {
  /** How long before their show a DJ may start. */
  readonly earlyStartMinutes: number;
  /** How long after it they may still be on. */
  readonly lateFinishMinutes: number;
  readonly maxDurationMinutes: number;
  /** How far ahead the next show is looked for. */
  readonly horizonDays: number;
}

/** One person's chance to broadcast: their show, and the wider window they may be on air in. */
export interface BroadcastSlot {
  readonly showId: string;
  readonly title: string;
  readonly startUtcMs: number;
  readonly endUtcMs: number;
  readonly opensAtUtcMs: number;
  readonly closesAtUtcMs: number;
}

/**
 * The person's slot that is open now or comes next, or null when they have none within the horizon. The extra minutes
 * before and after a show never reach into somebody else's.
 */
export function nextSlot(shows: readonly ShowRule[], timeZone: string, userId: string, nowUtcMs: number, rules: SlotRules): BroadcastSlot | null {
  const late = rules.lateFinishMinutes * MINUTE_MS;
  const early = rules.earlyStartMinutes * MINUTE_MS;
  // Back far enough to see a show that has ended but still allows a late finish, and the one before an early start.
  const all = occurrencesBetween(shows, timeZone, nowUtcMs - late - rules.maxDurationMinutes * MINUTE_MS, nowUtcMs + rules.horizonDays * DAY_MS, rules.maxDurationMinutes);
  const byId = new Map(shows.map((show) => [show.id, show]));
  const theirs = (showId: string) => byId.get(showId)?.djIds.includes(userId) === true;
  const others = all.filter((o) => !theirs(o.showId));
  const windows = all.filter((own) => theirs(own.showId)).map((own) => ({
    own,
    opensAtUtcMs: others.reduce((at, o) => (o.startUtcMs < own.startUtcMs ? Math.max(at, Math.min(o.endUtcMs, own.startUtcMs)) : at), own.startUtcMs - early),
    closesAtUtcMs: others.reduce((at, o) => (o.startUtcMs >= own.endUtcMs ? Math.min(at, o.startUtcMs) : at), own.endUtcMs + late),
  })).filter((window) => window.closesAtUtcMs > nowUtcMs);
  const first = windows[0];
  if (first === undefined) return null;
  // Their own shows that follow on without a break are one stretch of air time.
  let { closesAtUtcMs } = first;
  let { endUtcMs } = first.own;
  for (const next of windows.slice(1)) {
    if (next.opensAtUtcMs > closesAtUtcMs) break;
    closesAtUtcMs = Math.max(closesAtUtcMs, next.closesAtUtcMs);
    endUtcMs = Math.max(endUtcMs, next.own.endUtcMs);
  }
  return { showId: first.own.showId, title: byId.get(first.own.showId)?.title ?? "", startUtcMs: first.own.startUtcMs, endUtcMs, opensAtUtcMs: first.opensAtUtcMs, closesAtUtcMs };
}

/**
 * Whether this person belongs in the show the host is running: their own show is on by the clock, or they share the
 * host's show and its early or late minutes are open to them.
 */
export function onSameShow(shows: readonly ShowRule[], timeZone: string, userId: string, hostId: string, nowUtcMs: number, rules: SlotRules): boolean {
  const mine = nextSlot(shows, timeZone, userId, nowUtcMs, rules);
  if (mine === null || mine.opensAtUtcMs > nowUtcMs) return false;
  if (mine.startUtcMs <= nowUtcMs && nowUtcMs < mine.endUtcMs) return true;
  const host = nextSlot(shows, timeZone, hostId, nowUtcMs, rules);
  return host !== null && host.opensAtUtcMs <= nowUtcMs && host.showId === mine.showId && host.startUtcMs === mine.startUtcMs;
}
