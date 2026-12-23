import type { ModuleSignals } from "../../serverTypes";
import { busynessOf } from "../weights";

const HOUR_SECONDS = 3_600;
const DAY_SECONDS = 86_400;

/**
 * Whether the coming hour is usually busier than the rest of the day: the same clock hour on the past days, against the
 * whole of the last day, each as an average number of listeners. It is one read, as this runs every time the running
 * order is filled and a host allows only so many per request.
 */
export async function busyness(audience: NonNullable<ModuleSignals["audience"]>, channelId: string, nowMs: number, days: number): Promise<number> {
  const { hourSeconds, daySeconds } = await audience.hourAndDay(channelId, nowMs, days);
  return busynessOf(hourSeconds / (days * HOUR_SECONDS), daySeconds / DAY_SECONDS);
}
