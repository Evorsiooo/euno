import { Notice } from "../../../shared/ui/notice";
import type { Slot } from "../model/slot";

const clock = (utcMs: number, timeZone: string) => new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(utcMs);
const dayAndClock = (utcMs: number, timeZone: string) => new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZoneName: "short" }).format(utcMs);

/** Off air: when this DJ may go on. `canSchedule`: they may add shows themselves. */
export function SlotLine({ slot, canSchedule }: { slot: Slot; canSchedule: boolean }) {
  const { show, timeZone, open } = slot;
  if (show === null) {
    return <Notice tone="warn">{canSchedule ? "You have no show on the schedule. Add one on the Schedule page to go live." : "You have no show on the schedule. Ask an admin to add one."}</Notice>;
  }
  if (open) return <p className="break-anywhere font-semibold">{`${show.title}: you can be on air until ${clock(show.closesAtUtcMs, timeZone)}.`}</p>;
  return <p className="break-anywhere font-semibold">{`Your next show is ${show.title}, ${dayAndClock(show.startUtcMs, timeZone)}. You can go live from ${clock(show.opensAtUtcMs, timeZone)}.`}</p>;
}

/** On air, near the end of the DJ's show: when they will be cut off. */
export function endingSoon(slot: Slot | null, nowMs: number): string | null {
  const show = slot?.show ?? null;
  if (slot === null || show === null || !slot.open) return null;
  return nowMs + slot.skewMs >= show.endUtcMs - slot.warnMs ? `Your broadcast ends at ${clock(show.closesAtUtcMs, slot.timeZone)}.` : null;
}
