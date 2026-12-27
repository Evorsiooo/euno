/** The signed-in DJ's time slot, as the server works it out from the schedule. */
import { useEffect, useState } from "react";
import { send } from "../../../entities/http/send";
import { field } from "../../../entities/session/json";

export type Slot = {
  readonly open: boolean;
  /** The station's time zone: times are shown in it. */
  readonly timeZone: string;
  /** The server's time minus this device's. */
  readonly skewMs: number;
  /** How long before the end the DJ is warned. */
  readonly warnMs: number;
  readonly show: { readonly title: string; readonly startUtcMs: number; readonly endUtcMs: number; readonly opensAtUtcMs: number; readonly closesAtUtcMs: number } | null;
};

const TIMES = ["startUtcMs", "endUtcMs", "opensAtUtcMs", "closesAtUtcMs"] as const;

/** Null when there is nothing to tell: an admin, or no readable answer (the server still decides at Go live). */
export function readSlot(body: unknown, nowMs: number): Slot | null {
  const open = field(body, "open");
  const timeZone = field(body, "timeZone");
  const serverNow = field(body, "nowUtcMs");
  if (field(body, "anyTime") !== false || typeof open !== "boolean" || typeof timeZone !== "string" || typeof serverNow !== "number") return null;
  const title = field(body, "slot", "title");
  const times = TIMES.map((key) => field(body, "slot", key));
  const [startUtcMs, endUtcMs, opensAtUtcMs, closesAtUtcMs] = times as number[];
  const show = typeof title === "string" && times.every((time) => typeof time === "number") ? { title, startUtcMs: startUtcMs!, endUtcMs: endUtcMs!, opensAtUtcMs: opensAtUtcMs!, closesAtUtcMs: closesAtUtcMs! } : null;
  const warnMinutes = field(body, "warnMinutes");
  return { open, timeZone, skewMs: serverNow - nowMs, warnMs: (typeof warnMinutes === "number" ? warnMinutes : 0) * 60_000, show };
}

/** How often the slot is read again, so an added show or a passed start time shows without a reload. */
const REREAD_MS = 30_000;

export function useSlot(channelId: string): Slot | null {
  const [slot, setSlot] = useState<Slot | null>(null);
  useEffect(() => {
    let gone = false;
    const read = () =>
      send("GET", `/api/studio/slot?channelId=${encodeURIComponent(channelId)}`, undefined, new AbortController().signal)
        .then((reply) => {
          if (!gone && reply?.status === 200) setSlot(readSlot(reply.body, Date.now()));
        })
        .catch(() => undefined);
    void read();
    const timer = setInterval(() => void read(), REREAD_MS);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [channelId]);
  return slot;
}
