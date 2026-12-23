import type { SourcePlaylist, SourceSchedule, SourceStation, SourceStreamer } from "./source";

/** How AzuraCast's ideas become this station's. Plain functions, so every rule is tested on its own. */

export interface Limits {
  readonly maxNameLength: number;
  readonly maxWeight: number;
  readonly maxOncePerSongs: number;
  readonly maxOncePerMinutes: number;
}

export interface Hours {
  /** 0 is Sunday. */
  readonly days: readonly number[];
  readonly windows: readonly { readonly fromMinute: number; readonly toMinute: number }[];
  readonly fromDate: string | null;
  readonly toDate: string | null;
}

export interface PlannedPlaylist {
  readonly sourceId: number;
  readonly draft: {
    readonly name: string;
    readonly mode: "general" | "once_per_x_songs" | "once_per_x_minutes" | "sequential";
    readonly interval: number | null;
    readonly weight: number;
    readonly jingleMode: boolean;
    readonly enabled: boolean;
    readonly hours: Hours | null;
  };
}

/** Something that did not come over as it was. */
export type Note = string;

const clamp = (value: number, least: number, most: number): number => Math.min(most, Math.max(least, Math.round(value)));
export const minuteOf = (clock: number): number => clamp(Math.floor(clock / 100), 0, 23) * 60 + clamp(clock % 100, 0, 59);
const weekday = (isoDay: number): number => isoDay % 7;
const allDays = [0, 1, 2, 3, 4, 5, 6];
const daysOf = (item: SourceSchedule): number[] => (item.days.length === 0 ? allDays : [...new Set(item.days.map(weekday))].sort());

/** The "when it plays" of a playlist, or "no" when it cannot be said here. */
export function hoursOf(items: readonly SourceSchedule[]): Hours | null | "no" {
  const [first] = items;
  if (first === undefined) return null;
  if (items.some((item) => item.start === item.end || item.startDate !== first.startDate || item.endDate !== first.endDate)) return "no";
  const window = (item: SourceSchedule) => ({ fromMinute: minuteOf(item.start), toMinute: minuteOf(item.end) });
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const base = { fromDate: first.startDate, toDate: first.endDate };
  if (items.every((item) => same(window(item), window(first)))) return { ...base, days: [...new Set(items.flatMap(daysOf))].sort(), windows: [window(first)] };
  if (items.every((item) => same(daysOf(item), daysOf(first)))) return { ...base, days: daysOf(first), windows: items.map(window) };
  return "no";
}

type Mode = Pick<PlannedPlaylist["draft"], "mode" | "interval">;

function modeOf(playlist: SourcePlaylist, limits: Limits, note: (text: string) => void): Mode {
  const sequential = playlist.order === "sequential";
  if (playlist.type === "default") return { mode: sequential ? "sequential" : "general", interval: null };
  if (sequential && playlist.type !== "custom") note("plays in any order here, not in its fixed order");
  if (playlist.type === "once_per_x_songs") {
    if (playlist.perSongs < 2 || playlist.perSongs > limits.maxOncePerSongs) note("its number of songs was changed to fit this station's limits");
    return { mode: "once_per_x_songs", interval: clamp(playlist.perSongs, 2, limits.maxOncePerSongs) };
  }
  if (playlist.type === "once_per_x_minutes") {
    if (playlist.perMinutes < 1 || playlist.perMinutes > limits.maxOncePerMinutes) note("its number of minutes was changed to fit this station's limits");
    return { mode: "once_per_x_minutes", interval: clamp(playlist.perMinutes, 1, limits.maxOncePerMinutes) };
  }
  if (playlist.type === "once_per_hour") {
    note("plays once every 60 minutes, not at a set minute of the hour");
    return { mode: "once_per_x_minutes", interval: clamp(60, 1, limits.maxOncePerMinutes) };
  }
  note("had advanced rules, which have no match here; it was added switched off");
  return { mode: "general", interval: null };
}

function planOne(playlist: SourcePlaylist, name: string, limits: Limits, note: (text: string) => void): PlannedPlaylist {
  const mode = modeOf(playlist, limits, note);
  const hours = hoursOf(playlist.schedule);
  if (hours === "no") note("its times could not be copied; it was added switched off, so set them and switch it on");
  if (playlist.schedule.some((item) => item.playOnce)) note("played once per scheduled time there; here it repeats while its time lasts");
  if (playlist.options.length > 0) note("had extra playback options, which were not copied");
  if (playlist.weight > limits.maxWeight) note("its weight was lowered to this station's largest");
  return {
    sourceId: playlist.id,
    draft: {
      name,
      ...mode,
      weight: clamp(playlist.weight || 1, 1, limits.maxWeight),
      jingleMode: playlist.jingle,
      enabled: playlist.enabled && hours !== "no" && playlist.type !== "custom",
      hours: hours === "no" ? null : hours,
    },
  };
}

export function planPlaylists(playlists: readonly SourcePlaylist[], limits: Limits): { readonly planned: readonly PlannedPlaylist[]; readonly notes: readonly Note[] } {
  const planned: PlannedPlaylist[] = [];
  const notes: Note[] = [];
  for (const playlist of playlists) {
    const name = playlist.name.trim().slice(0, limits.maxNameLength).trim() || `Playlist ${playlist.id}`;
    const note = (text: string) => notes.push(`Playlist "${name}": ${text}.`);
    if (playlist.source !== "songs") {
      note("was not added: playlists of web streams, of other playlists or of requests have no match here");
      continue;
    }
    planned.push(planOne(playlist, name, limits, note));
  }
  if (playlists.some((p) => p.requests)) notes.push("Which playlists take song requests was not copied. Choose them on the Modules page.");
  return { planned, notes };
}

export interface PlannedShow {
  readonly username: string;
  readonly title: string;
  readonly startDate: string;
  readonly startTime: string;
  readonly durationMinutes: number;
  readonly untilDate: string | null;
}

const DAY_MS = 86_400_000;
const clock = (minute: number): string => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const dateMs = (date: string): number => Date.parse(`${date}T00:00:00Z`);

/** The first date from `from` on (`YYYY-MM-DD`) that falls on a weekday (0 is Sunday). */
export function nextOn(day: number, from: string): string {
  const start = dateMs(from);
  const ahead = (day - new Date(start).getUTCDay() + 7) % 7;
  return new Date(start + ahead * DAY_MS).toISOString().slice(0, 10);
}

function showsOf(streamer: SourceStreamer, today: string, note: (text: string) => void): PlannedShow[] {
  const shows: PlannedShow[] = [];
  for (const item of streamer.schedule) {
    if (item.start === item.end) {
      note("a time with no length was not added to the schedule");
      continue;
    }
    if (item.endDate !== null && item.endDate < today) continue;
    const from = item.startDate !== null && item.startDate > today ? item.startDate : today;
    const start = minuteOf(item.start);
    for (const day of daysOf(item)) {
      const startDate = nextOn(day, from);
      if (item.endDate !== null && startDate > item.endDate) continue;
      shows.push({
        username: streamer.username.trim().toLowerCase(),
        title: (streamer.displayName || streamer.username).trim(),
        startDate,
        startTime: clock(start),
        durationMinutes: (minuteOf(item.end) - start + 1_440) % 1_440,
        untilDate: item.endDate,
      });
    }
  }
  return shows;
}

export interface PlannedDj {
  readonly username: string;
  readonly shows: readonly PlannedShow[];
}

export function planDjs(streamers: readonly SourceStreamer[] | null, today: string): { readonly djs: readonly PlannedDj[]; readonly notes: readonly Note[] } {
  if (streamers === null) return { djs: [], notes: ["DJ accounts were not read: this key may not see them."] };
  const notes: Note[] = [];
  const djs: PlannedDj[] = [];
  for (const streamer of streamers) {
    const username = streamer.username.trim().toLowerCase();
    if (username === "") continue;
    if (!streamer.active) {
      notes.push(`DJ "${username}" was switched off there, so no account was made.`);
      continue;
    }
    djs.push({ username, shows: showsOf(streamer, today, (text) => notes.push(`DJ "${username}": ${text}.`)) });
  }
  return { djs, notes };
}

/** What AzuraCast has that has no place here, said once. */
export function generalNotes(station: SourceStation): readonly Note[] {
  const notes: Note[] = ["Stream outputs, relays, podcasts, file transfer accounts, listening history and custom code were not copied. This station works without them."];
  if (station.files.some((file) => file.fades)) notes.push("Per-song fade and volume changes were not copied. This station sets fades and loudness itself.");
  return notes;
}
