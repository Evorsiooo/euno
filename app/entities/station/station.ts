import { useSyncExternalStore } from "react";
import {
  DEFAULT_CLIENT_REQUEST_TIMEOUT_SECONDS,
  DEFAULT_STATION_NAME,
  DEFAULT_STATION_TAGLINE,
  DEFAULT_STATION_TIME_ZONE,
} from "../../../core";
import { field } from "../session/json";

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
const listeners = new Set<() => void>();

function load(): void {
  fetch("/api/station-settings", { credentials: "same-origin" })
    .then(async (response) => (response.status === 200 ? stationFromAnswer(await response.json().catch(() => null)) : null))
    .then((next) => {
      if (next === null) return;
      current = next;
      for (const listener of listeners) listener();
    })
    // The fallback stays: the screens work without the station's own values.
    .catch(() => undefined);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!started) {
    started = true;
    load();
  }
  return () => listeners.delete(listener);
}

/** The station's name, tagline, time zone and request time limit. One shared read per page load. */
export function useStation(): StationSettings {
  return useSyncExternalStore(subscribe, () => current, () => STATION_FALLBACK);
}

/** Reads the public settings again (after the admin saved the Station page). */
export function refreshStation(): void {
  load();
}
