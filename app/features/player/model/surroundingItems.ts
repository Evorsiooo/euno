import type { TimelineItem } from "../../../../core";

/** The item on air now and the one after it. Jingles are left out: listeners never see them. */
export function surroundingItems(timeline: readonly TimelineItem[], serverNow: number | null): { readonly current: TimelineItem | null; readonly next: TimelineItem | null } {
  if (serverNow === null) return { current: null, next: null };
  const shown = timeline.filter((item) => !item.isJingle);
  return {
    current: shown.find((item) => item.startUtcMs <= serverNow && serverNow < item.endUtcMs) ?? null,
    next: shown.find((item) => item.startUtcMs > serverNow) ?? null,
  };
}
