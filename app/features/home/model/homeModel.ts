import { DEFAULT_HOME_BLOCKS, HOME_BLOCK_IDS, MAX_HOME_LINKS, type HomeBlockSetting, type HomeLink } from "../../../../core";
import { field } from "../../../entities/session/json";

export type HomeSettings = {
  readonly blocks: readonly HomeBlockSetting[];
  readonly links: readonly HomeLink[];
  readonly refreshMs: number;
  readonly offAirMaxMs: number;
};

export const HOME_FALLBACK: HomeSettings = { blocks: DEFAULT_HOME_BLOCKS, links: [], refreshMs: 30_000, offAirMaxMs: 600_000 };

const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const within = (value: unknown, min: number, max: number, fallback: number): number => (typeof value === "number" && value >= min && value <= max ? value : fallback);

/** A web address a link may point to; anything else (a script, a file) is left out, whatever the server sent. */
export function webAddress(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/** The Home's part of the public settings answer. A missing or wrong value keeps its fallback. */
export function homeFromAnswer(body: unknown): HomeSettings {
  const blocks = list(field(body, "settings", "homepage", "blocks")).flatMap((item): HomeBlockSetting[] => {
    const id = HOME_BLOCK_IDS.find((known) => known === field(item, "id"));
    return id === undefined ? [] : [{ id, enabled: field(item, "enabled") !== false }];
  });
  const links = list(field(body, "settings", "homepage", "links"))
    .slice(0, MAX_HOME_LINKS)
    .flatMap((item): HomeLink[] => {
      const label = text(field(item, "label"));
      const url = webAddress(text(field(item, "url")));
      return label.trim() === "" || url === null ? [] : [{ label, url }];
    });
  return {
    blocks: blocks.length === 0 ? HOME_FALLBACK.blocks : blocks,
    links,
    refreshMs: within(field(body, "settings", "player", "homeRefreshMs"), 10_000, 600_000, HOME_FALLBACK.refreshMs),
    offAirMaxMs: within(field(body, "settings", "player", "offAirRecheckMaxMs"), 5_000, 3_600_000, HOME_FALLBACK.offAirMaxMs),
  };
}

export type OnAirNow = { readonly mode: "live" | "auto_dj" | "offline"; readonly offAir: boolean; readonly title: string | null; readonly artist: string; readonly coverUrl: string | null };

export function nowFromAnswer(body: unknown): OnAirNow | null {
  const mode = field(body, "nowPlaying", "mode");
  if (mode !== "live" && mode !== "auto_dj" && mode !== "offline") return null;
  const title = text(field(body, "nowPlaying", "track", "title"));
  const cover = field(body, "nowPlaying", "track", "coverUrl");
  return { mode, offAir: mode === "offline", title: title.trim() === "" ? null : title, artist: text(field(body, "nowPlaying", "track", "artist")), coverUrl: typeof cover === "string" ? cover : null };
}

export type Played = { readonly startedAtUtcMs: number; readonly title: string; readonly artist: string };

export function recentFromAnswer(body: unknown): readonly Played[] | null {
  const entries = field(body, "entries");
  if (!Array.isArray(entries)) return null;
  return (entries as readonly unknown[]).flatMap((entry): Played[] => {
    const startedAtUtcMs = field(entry, "startedAtUtcMs");
    const title = text(field(entry, "title"));
    return typeof startedAtUtcMs === "number" && title !== "" ? [{ startedAtUtcMs, title, artist: text(field(entry, "artist")) }] : [];
  });
}

export type Coming = { readonly key: string; readonly title: string; readonly startUtcMs: number; readonly hosts: readonly string[] };

/** How many shows "Up next" names. */
const UP_NEXT = 3;

export function upNextFromAnswer(body: unknown, nowMs: number): readonly Coming[] | null {
  const shows = field(body, "shows");
  if (!Array.isArray(shows)) return null;
  return (shows as readonly unknown[])
    .flatMap((show): Coming[] => {
      const startUtcMs = field(show, "startUtcMs");
      const title = text(field(show, "title"));
      if (typeof startUtcMs !== "number" || title === "" || startUtcMs <= nowMs) return [];
      return [{ key: `${text(field(show, "showId"))}-${startUtcMs}`, title, startUtcMs, hosts: list(field(show, "hosts")).map(text) }];
    })
    .slice(0, UP_NEXT);
}

export type LiveShow = { readonly live: boolean; readonly nextPollSeconds: number };

export function liveFromAnswer(body: unknown): LiveShow | null {
  const status = field(body, "status");
  if (status !== "ok" && status !== "none") return null;
  return { live: field(body, "live") === true, nextPollSeconds: within(field(body, "nextPollSeconds"), 1, 3_600, 60) };
}
