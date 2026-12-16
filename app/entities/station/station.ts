import { useSyncExternalStore } from "react";
import {
  DEFAULT_CLIENT_REQUEST_TIMEOUT_SECONDS,
  DEFAULT_STATION_NAME,
  DEFAULT_STATION_TAGLINE,
  DEFAULT_STATION_TIME_ZONE,
} from "../../../core";
import { field } from "../session/json";
import { requestLimit } from "../session/requestLimit";

/** The station's public look and the browser's request time limit, from the public settings read. */
export type StationSettings = {
  readonly name: string;
  readonly tagline: string;
  readonly timeZone: string;
  readonly requestTimeoutSeconds: number;
};

/** What the screens use until the read answers, and when it never does. The same seed values the server starts from. */
export const STATION_FALLBACK: StationSettings = {
  name: DEFAULT_STATION_NAME,
  tagline: DEFAULT_STATION_TAGLINE,
  timeZone: DEFAULT_STATION_TIME_ZONE,
  requestTimeoutSeconds: DEFAULT_CLIENT_REQUEST_TIMEOUT_SECONDS,
};

/** Reads the public settings answer. Any missing or wrongly typed value keeps its fallback. Exported for tests. */
export function stationFromAnswer(body: unknown): StationSettings {
  const name = field(body, "settings", "station", "name");
  const tagline = field(body, "settings", "station", "tagline");
  const timeZone = field(body, "settings", "station", "timeZone");
  const timeout = field(body, "settings", "station", "requestTimeoutSeconds");
  return {
    name: typeof name === "string" && name.trim() !== "" ? name : STATION_FALLBACK.name,
    tagline: typeof tagline === "string" ? tagline : STATION_FALLBACK.tagline,
    timeZone: typeof timeZone === "string" && timeZone !== "" ? timeZone : STATION_FALLBACK.timeZone,
    requestTimeoutSeconds: typeof timeout === "number" && timeout >= 1 ? timeout : STATION_FALLBACK.requestTimeoutSeconds,
  };
}

let current: StationSettings = STATION_FALLBACK;
let started = false;
let running: AbortController | null = null;
const listeners = new Set<() => void>();

/**
 * Reads the public settings. A newer read cancels an older one still running, so an old answer can never replace a new one.
 * `fresh` skips the browser's stored answer (after the admin saved, the stored one is the old name). The read has the station's
 * own time limit; if it fails the values stay as they were (the fallback at first), and the next page load tries again.
 */
function load(fresh: boolean): void {
  running?.abort();
  const controller = new AbortController();
  running = controller;
  const limit = requestLimit(controller.signal, current.requestTimeoutSeconds);
  fetch("/api/station-settings", { credentials: "same-origin", signal: limit.signal, ...(fresh ? { cache: "reload" as const } : {}) })
    .then(async (response) => (response.status === 200 ? stationFromAnswer(await response.json().catch(() => null)) : null))
    .then((next) => {
      if (next === null || controller.signal.aborted) return;
      current = next;
      for (const listener of listeners) listener();
    })
    .catch(() => undefined)
    .finally(() => {
      limit.done();
      if (running === controller) running = null;
    });
}

/** Subscribes to changes. The first subscriber starts the one shared read of the page load. Exported for tests. */
export function subscribeStation(listener: () => void): () => void {
  listeners.add(listener);
  if (!started) {
    started = true;
    load(false);
  }
  return () => listeners.delete(listener);
}

/** The values now. Exported for tests. */
export function currentStation(): StationSettings {
  return current;
}

/** The station's name, tagline, time zone and request time limit. One shared read per page load. */
export function useStation(): StationSettings {
  return useSyncExternalStore(subscribeStation, currentStation, () => STATION_FALLBACK);
}

/** Reads the public settings again, past the browser's stored answer (after the admin saved the Station page). */
export function refreshStation(): void {
  load(true);
}
