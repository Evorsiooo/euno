import { useCallback, useEffect, useState } from "react";
import { dayNumberAt, offsetAt } from "../../../../core";
import { send } from "../../../entities/http/send";
import { field } from "../../../entities/session/json";

export type PublicShow = {
  readonly showId: string;
  readonly title: string;
  readonly description: string;
  readonly hosts: readonly string[];
  readonly artworkUrl: string | null;
  readonly startUtcMs: number;
  readonly endUtcMs: number;
};

export type PublicSchedule = {
  /** How far the server's clock is ahead of this device's. */
  readonly clockOffsetMs: number;
  /** The answer holds nothing from this moment on. */
  readonly toUtcMs: number;
  /** The server left later shows out because the list is too long. */
  readonly cut: boolean;
  readonly shows: readonly PublicShow[];
};

function showFrom(item: unknown): PublicShow | null {
  const [showId, title, description, hosts, startUtcMs, endUtcMs] = ["showId", "title", "description", "hosts", "startUtcMs", "endUtcMs"].map((key) => field(item, key));
  if (typeof showId !== "string" || typeof title !== "string" || typeof description !== "string") return null;
  if (!Array.isArray(hosts) || !hosts.every((h) => typeof h === "string") || typeof startUtcMs !== "number" || typeof endUtcMs !== "number") return null;
  const artwork = field(item, "artworkUrl");
  return { showId, title, description, hosts: hosts, artworkUrl: typeof artwork === "string" ? artwork : null, startUtcMs, endUtcMs };
}

/** Reads the public schedule answer. Null when it does not have the expected shape. A cached answer keeps the device's clock. */
export function scheduleFromAnswer(body: unknown, nowMs: number): PublicSchedule | null {
  const items = field(body, "shows");
  const server = field(body, "serverTimeUtcMs");
  const toUtcMs = field(body, "toUtcMs");
  if (!Array.isArray(items) || typeof server !== "number" || typeof toUtcMs !== "number") return null;
  const shows = (items as unknown[]).map(showFrom);
  if (shows.some((s) => s === null)) return null;
  // The answer may come from a cache, so its time can be old; only a server clock ahead of this device is believed.
  return { clockOffsetMs: Math.max(0, server - nowMs), toUtcMs, cut: field(body, "cut") === true, shows: (shows as PublicShow[]).sort((a, b) => a.startUtcMs - b.startUtcMs) };
}

export type State = { readonly status: "loading" } | { readonly status: "error" } | ({ readonly status: "ready" } & PublicSchedule);

export function usePublicSchedule(): { readonly state: State; readonly reload: () => void } {
  const [state, setState] = useState<State>({ status: "loading" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    send("GET", "/api/schedule", undefined, controller.signal)
      .then((reply) => {
        const schedule = reply !== null && reply.status === 200 ? scheduleFromAnswer(reply.body, Date.now()) : null;
        setState((now) => (schedule !== null ? { status: "ready", ...schedule } : now.status === "ready" ? now : { status: "error" }));
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [round]);
  // A page left open reads again when the visitor comes back to it, keeping what is shown until the answer arrives.
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === "visible") setRound((n) => n + 1);
    };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, []);
  const reload = useCallback(() => {
    setState({ status: "loading" });
    setRound((n) => n + 1);
  }, []);
  return { state, reload };
}

export type Day = { readonly day: number; readonly shows: readonly PublicShow[] };

/** The week from today in the visitor's time zone, cut to the days the answer covers. A show that runs past midnight is listed on both days. */
export function weekFrom(shows: readonly PublicShow[], nowMs: number, timeZone: string, toUtcMs: number): readonly Day[] {
  const today = dayNumberAt(nowMs, timeZone);
  // A show that runs past midnight is listed on both of its days.
  const coversDay = (show: PublicShow, day: number) => dayNumberAt(show.startUtcMs, timeZone) <= day && day <= dayNumberAt(show.endUtcMs - 1, timeZone);
  const length = Math.min(7, Math.max(1, dayNumberAt(toUtcMs - 1, timeZone) - today + 1));
  return Array.from({ length }, (_, i) => ({ day: today + i, shows: shows.filter((show) => coversDay(show, today + i)) }));
}

/** A show cut to one day of the visitor's clock, in minutes after midnight. */
export type DayBlock = { readonly show: PublicShow; readonly startMin: number; readonly endMin: number };

export const minuteOfDay = (utcMs: number, day: number, timeZone: string): number => Math.round((utcMs + offsetAt(utcMs, timeZone) - day * 86_400_000) / 60_000);

/** Every show with a part on that day, so one that runs past midnight is on both. */
export function blocksOn(shows: readonly PublicShow[], day: number, timeZone: string): readonly DayBlock[] {
  return shows
    .map((show) => ({ show, startMin: Math.max(0, minuteOfDay(show.startUtcMs, day, timeZone)), endMin: Math.min(24 * 60, minuteOfDay(show.endUtcMs, day, timeZone)) }))
    .filter((block) => block.endMin > block.startMin);
}
