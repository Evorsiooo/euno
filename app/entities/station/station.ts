import { useSyncExternalStore } from "react";
import {
  DEFAULT_ACCENT_CHROMA,
  DEFAULT_ACCENT_HUE,
  DEFAULT_CLIENT_REQUEST_TIMEOUT_SECONDS,
  DEFAULT_STATION_NAME,
  DEFAULT_STATION_TAGLINE,
  DEFAULT_STATION_TIME_ZONE,
  DEFAULT_THEME_CHOICE,
  DEFAULT_TYPE_CHOICE,
  MAX_ACCENT_CHROMA,
  MIN_ACCENT_LABEL_CONTRAST,
  THEME_CHOICES,
  TYPE_CHOICES,
  accentLabelContrast,
  type ThemeChoice,
  type TypeChoice,
} from "../../../core";
import { field } from "../session/json";
import { requestLimit } from "../session/requestLimit";
import { keepAnswer, keptAnswer } from "./kept";
import { applyScreenTimings } from "./timings";

/** The station's public look and the browser's request time limit, from the public settings read. */
export type StationSettings = {
  readonly name: string;
  readonly tagline: string;
  readonly timeZone: string;
  readonly requestTimeoutSeconds: number;
  /** The accent colour (hue in degrees, chroma) and the theme the station starts people on. */
  readonly accentHue: number;
  readonly accentChroma: number;
  readonly themeDefault: ThemeChoice;
  readonly typePreset: TypeChoice;
  /** The uploaded station logo, or null. */
  readonly logoUrl: string | null;
  /** The ids of the optional modules the admin switched on. */
  readonly modules: readonly string[];
};

/** What the screens use until the read answers, and when it never does. The same seed values the server starts from. */
export const STATION_FALLBACK: StationSettings = {
  name: DEFAULT_STATION_NAME,
  tagline: DEFAULT_STATION_TAGLINE,
  timeZone: DEFAULT_STATION_TIME_ZONE,
  requestTimeoutSeconds: DEFAULT_CLIENT_REQUEST_TIMEOUT_SECONDS,
  accentHue: DEFAULT_ACCENT_HUE,
  accentChroma: DEFAULT_ACCENT_CHROMA,
  themeDefault: DEFAULT_THEME_CHOICE,
  typePreset: DEFAULT_TYPE_CHOICE,
  logoUrl: null,
  modules: [],
};

function textOr(value: unknown, fallback: string, allowEmpty = false): string {
  return typeof value === "string" && (allowEmpty || value.trim() !== "") ? value : fallback;
}

function numberOr(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && value >= min && value <= max ? value : fallback;
}

/** Reads the public settings answer. Any missing or wrongly typed value keeps its fallback. Exported for tests. */
export function stationFromAnswer(body: unknown): StationSettings {
  const station = field(body, "settings", "station");
  const look = field(body, "settings", "appearance");
  // The server already refuses an unreadable accent; the browser checks again so a bad or old cached answer cannot apply one.
  const hue = numberOr(field(look, "accentHue"), 0, 360, STATION_FALLBACK.accentHue);
  const chroma = numberOr(field(look, "accentChroma"), 0, MAX_ACCENT_CHROMA, STATION_FALLBACK.accentChroma);
  const readable = accentLabelContrast(hue, chroma) >= MIN_ACCENT_LABEL_CONTRAST;
  const logoUrl = field(body, "logoUrl");
  const modules = field(body, "settings", "modules", "enabled");
  return {
    modules: Array.isArray(modules) ? modules.filter((id): id is string => typeof id === "string") : STATION_FALLBACK.modules,
    logoUrl: typeof logoUrl === "string" ? logoUrl : null,
    name: textOr(field(station, "name"), STATION_FALLBACK.name),
    tagline: textOr(field(station, "tagline"), STATION_FALLBACK.tagline, true),
    timeZone: textOr(field(station, "timeZone"), STATION_FALLBACK.timeZone),
    requestTimeoutSeconds: numberOr(field(station, "requestTimeoutSeconds"), 1, Number.MAX_SAFE_INTEGER, STATION_FALLBACK.requestTimeoutSeconds),
    accentHue: readable ? hue : STATION_FALLBACK.accentHue,
    accentChroma: readable ? chroma : STATION_FALLBACK.accentChroma,
    themeDefault: THEME_CHOICES.find((choice) => choice === field(look, "themeDefault")) ?? STATION_FALLBACK.themeDefault,
    typePreset: TYPE_CHOICES.find((choice) => choice === field(look, "typePreset")) ?? STATION_FALLBACK.typePreset,
  };
}

/** One public settings answer: the station's look, and the screen timings that come with it. */
function readAnswer(body: unknown): StationSettings {
  applyScreenTimings(body);
  return stationFromAnswer(body);
}

/** The longest a first visit is held back for the station's name and colours, so they do not flash. */
const FIRST_VISIT_HOLD_MS = 1_500;

const last = keptAnswer();
let current: StationSettings = last === null ? STATION_FALLBACK : readAnswer(last);
/** False only on a first visit, until the read answered, failed or took too long. */
let known = last !== null;
let started = false;
let running: AbortController | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

function markKnown(): void {
  if (known) return;
  known = true;
  tell();
}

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
    .then(async (response): Promise<unknown> => (response.status === 200 ? response.json().catch(() => null) : null))
    .then((body) => {
      if (body === null || controller.signal.aborted) return;
      keepAnswer(body);
      current = readAnswer(body);
      known = true;
      tell();
    })
    .catch(() => undefined)
    .finally(() => {
      limit.done();
      if (running !== controller) return;
      running = null;
      markKnown();
    });
}

/** Subscribes to changes. The first subscriber starts the one shared read of the page load. Exported for tests. */
export function subscribeStation(listener: () => void): () => void {
  listeners.add(listener);
  if (!started) {
    started = true;
    if (!known) setTimeout(markKnown, FIRST_VISIT_HOLD_MS);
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

/** Whether the name and colours are this station's own (or it is time to stop waiting for them). */
export function useStationKnown(): boolean {
  return useSyncExternalStore(subscribeStation, () => known, () => true);
}

/** Reads the public settings again, past the browser's stored answer (after the admin saved the Station page). */
export function refreshStation(): void {
  load(true);
}

/**
 * Puts the station's accent colour and default theme on the page. Lightness stays fixed in the tokens, so any hue keeps
 * readable contrast (the server refuses one that does not). "System" leaves the theme to the person's device.
 */
export function applyAppearance(settings: StationSettings, root: HTMLElement = document.documentElement, ownTheme = false): void {
  root.style.setProperty("--station-accent-hue", String(settings.accentHue));
  root.style.setProperty("--station-accent-chroma", String(settings.accentChroma));
  if (settings.typePreset === DEFAULT_TYPE_CHOICE) delete root.dataset.type;
  else root.dataset.type = settings.typePreset;
  // The embedded player has a theme setting of its own.
  if (ownTheme) return;
  if (settings.themeDefault === "system") delete root.dataset.theme;
  else root.dataset.theme = settings.themeDefault;
}
