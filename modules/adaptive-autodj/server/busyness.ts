import type { AudiencePoint, ModuleSignals } from "../../serverTypes";
import { busynessOf } from "../weights";

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** Listener-seconds, as an average number of listeners over the stretch. */
const average = (points: readonly AudiencePoint[], stretchMs: number) =>
  points.reduce((sum, point) => sum + point.listeners * point.seconds, 0) / (stretchMs / 1_000);

/**
 * Whether the coming hour is usually busier than the rest of the day: the same clock hour on the past days, against the
 * whole of the last day. A few narrow reads, as this runs every time the running order is filled.
 */
export async function busyness(audience: NonNullable<ModuleSignals["audience"]>, channelId: string, nowMs: number, days: number): Promise<number> {
  const sameHour = await Promise.all(
    Array.from({ length: days }, (_, back) => {
      const from = nowMs - (back + 1) * DAY_MS;
      return audience.points(channelId, from, from + HOUR_MS);
    }),
  );
  const lastDay = await audience.points(channelId, nowMs - DAY_MS, nowMs);
  return busynessOf(average(sameHour.flat(), days * HOUR_MS), average(lastDay, DAY_MS));
}
