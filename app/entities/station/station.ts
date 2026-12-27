import { useSyncExternalStore } from "react";
import {
  DEFAULT_CLIENT_REQUEST_TIMEOUT_SECONDS,
  DEFAULT_STATION_NAME,
  DEFAULT_STATION_TAGLINE,
  DEFAULT_STATION_TIME_ZONE,
  DEFAULT_THEME_CHOICE,
  DEFAULT_TYPE_CHOICE,
  NO_THEME,
  THEME_CHOICES,
  TYPE_CHOICES,
  type ThemeChoice,
  type TypeChoice,
  type ThemeColors,
} from "../../../core";
import { field } from "../session/json";
import { requestLimit } from "../session/requestLimit";
import { keepAnswer, keptAnswer } from "./kept";
import { applyColors, colorsFromAnswer } from "./colors";
import { applyScreenTimings } from "./timings";

/** The station's public look and the browser's request time limit, from the public settings read. */
export type StationSettings = {
  readonly name: string;
  readonly tagline: string;
  readonly timeZone: string;
  readonly requestTimeoutSeconds: number;
  /** The theme's changed colours, and whether the station starts people on light or dark. */
  readonly colors: ThemeColors;
  readonly themeDefault: ThemeChoice;
  readonly typePreset: TypeChoice;
  /** The id of the design module that lays out the public page. */
  readonly design: string;
  /** The uploaded station logos, each null when there is none: square and wide, with optional ones for dark mode. */
  readonly logoUrl: string | null;
  readonly logoDarkUrl: string | null;
  readonly wideLogoUrl: string | null;
  readonly wideLogoDarkUrl: string | null;
  /** The ids of the optional modules the admin switched on. */
  readonly modules: readonly string[];
};

/** What the screens use until the read answers, and when it never does. The same seed values the server starts from. */
export const STATION_FALLBACK: StationSettings = {
  name: DEFAULT_STATION_NAME,
  tagline: DEFAULT_STATION_TAGLINE,
  timeZone: DEFAULT_STATION_TIME_ZONE,
  requestTimeoutSeconds: DEFAULT_CLIENT_REQUEST_TIMEOUT_SECONDS,
  colors: NO_THEME,
  themeDefault: DEFAULT_THEME_CHOICE,
  typePreset: DEFAULT_TYPE_CHOICE,
  design: "design-stage",
  logoUrl: null,
  logoDarkUrl: null,
  wideLogoUrl: null,
  wideLogoDarkUrl: null,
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
  const address = (name: string) => {
    const url = field(body, name);
    return typeof url === "string" ? url : null;
  };
  const modules = field(body, "settings", "modules", "enabled");
  return {
    modules: Array.isArray(modules) ? modules.filter((id): id is string => typeof id === "string") : STATION_FALLBACK.modules,
    logoUrl: address("logoUrl"),
    logoDarkUrl: address("logoDarkUrl"),
    wideLogoUrl: address("wideLogoUrl"),
    wideLogoDarkUrl: address("wideLogoDarkUrl"),
    name: textOr(field(station, "name"), STATION_FALLBACK.name),
    tagline: textOr(field(station, "tagline"), STATION_FALLBACK.tagline, true),
    timeZone: textOr(field(station, "timeZone"), STATION_FALLBACK.timeZone),
    requestTimeoutSeconds: numberOr(field(station, "requestTimeoutSeconds"), 1, Number.MAX_SAFE_INTEGER, STATION_FALLBACK.requestTimeoutSeconds),
    colors: colorsFromAnswer(field(look, "colors")),
    themeDefault: THEME_CHOICES.find((choice) => choice === field(look, "themeDefault")) ?? STATION_FALLBACK.themeDefault,
    typePreset: TYPE_CHOICES.find((choice) => choice === field(look, "typePreset")) ?? STATION_FALLBACK.typePreset,
    design: typeof field(look, "design") === "string" ? (field(look, "design") as string) : STATION_FALLBACK.design,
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
 * The read `index.html` started while the app was still downloading, taken by the first load. It carries no signal of
 * its own, so the time limit is on the wait for it.
 */
function startedByPage(signal: AbortSignal): Promise<Response> | undefined {
  const page = globalThis as { eunoStationRead?: Promise<Response> };
  const read = page.eunoStationRead;
  if (read === undefined) return undefined;
  delete page.eunoStationRead;
  return Promise.race([read, new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new Error("timed out")), { once: true }))]);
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
  const early = startedByPage(limit.signal);
  const read = early !== undefined && !fresh ? early : fetch("/api/station-settings", { credentials: "same-origin", signal: limit.signal, ...(fresh ? { cache: "reload" as const } : {}) });
  read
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

/** What this person chose for this device, over the station's default. Null follows the station. */
export type OwnTheme = "light" | "dark" | null;

const OWN_THEME_KEY = "euno.theme";

export function ownThemeChoice(): OwnTheme {
  try {
    const kept = window.localStorage.getItem(OWN_THEME_KEY);
    return kept === "light" || kept === "dark" ? kept : null;
  } catch {
    return null;
  }
}

export function chooseOwnTheme(theme: OwnTheme): void {
  try {
    if (theme === null) window.localStorage.removeItem(OWN_THEME_KEY);
    else window.localStorage.setItem(OWN_THEME_KEY, theme);
  } catch {
    // Storage is blocked: the choice holds until the page is closed.
  }
  // Only light or dark changes: colours being tried out on the Appearance page stay as they are.
  const shown = theme ?? current.themeDefault;
  if (shown === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = shown;
}

/**
 * Puts the station's theme colours, lettering and default light or dark on the page. "System" leaves the theme to the person's device.
 */
export function applyAppearance(settings: StationSettings, root: HTMLElement = document.documentElement, ownTheme = false): void {
  applyColors(root.ownerDocument, settings.colors);
  if (settings.typePreset === DEFAULT_TYPE_CHOICE) delete root.dataset.type;
  else root.dataset.type = settings.typePreset;
  // The embedded player has a theme setting of its own.
  if (ownTheme) return;
  const theme = ownThemeChoice() ?? settings.themeDefault;
  if (theme === "system") delete root.dataset.theme;
  else root.dataset.theme = theme;
}
