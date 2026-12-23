import { field } from "../../../app/entities/session/json";
import { ok, rowsOf, type Send } from "./api";
import { generalNotes, planDjs, planPlaylists, type Limits, type Note, type PlannedPlaylist } from "./mapping";
import { bringPeople } from "./people";
import type { SourceFile, SourceStation } from "./source";
import { bringTrack, fileName, type TrackDeps, type TrackOutcome } from "./tracks";

/**
 * Moving a station over: songs, then playlists, then DJs and their times. Running it again continues where it
 * stopped: songs already here are not sent again, and playlists, accounts and shows are matched by name.
 */

export interface MigrateDeps extends TrackDeps {
  readonly send: Send;
  /** How many songs are worked on at once. */
  readonly atOnce: number;
  /** `YYYY-MM-DD`. */
  readonly today: string;
  readonly useTimeZone: boolean;
  readonly progress: (step: string, done: number, total: number) => void;
}

export interface Report {
  readonly added: number;
  readonly already: number;
  readonly failed: number;
  readonly playlists: number;
  readonly accounts: number;
  readonly shows: number;
  readonly notes: readonly Note[];
}

async function inLanes<T>(items: readonly T[], lanes: number, signal: AbortSignal, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (next < items.length && !signal.aborted) {
      const item = items[next];
      next += 1;
      if (item !== undefined) await work(item);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(lanes, items.length)) }, lane));
  if (signal.aborted) throw new Error("stopped");
}

async function bringSongs(deps: MigrateDeps, files: readonly SourceFile[], notes: Note[]) {
  const ids = new Map<number, string>();
  const counts = { added: 0, already: 0, failed: 0 };
  let done = 0;
  let cuesLost = 0;
  const record = (file: SourceFile, outcome: TrackOutcome) => {
    counts[outcome.status] += 1;
    if (outcome.status === "failed") notes.push(`Song "${fileName(file.path)}" was not added. ${outcome.reason}`);
    else {
      ids.set(file.id, outcome.trackId);
      if (outcome.cuesLost) cuesLost += 1;
    }
  };
  deps.progress("Songs", 0, files.length);
  await inLanes(files, deps.atOnce, deps.signal, async (file) => {
    record(file, await bringTrack(deps, file));
    done += 1;
    deps.progress("Songs", done, files.length);
  });
  if (cuesLost > 0) notes.push(`Cue points of ${cuesLost} ${cuesLost === 1 ? "song" : "songs"} did not fit and were not copied.`);
  return { ids, counts };
}

async function copyLyrics(deps: MigrateDeps, files: readonly SourceFile[], ids: ReadonlyMap<number, string>, notes: Note[]): Promise<void> {
  const withWords = files.filter((file) => file.lyrics.trim() !== "" && ids.has(file.id));
  let unread = 0;
  for (const [index, file] of withWords.entries()) {
    deps.progress("Lyrics", index, withWords.length);
    const trackId = ids.get(file.id) ?? "";
    const had = await deps.send("GET", `/api/modules/lyrics/track?trackId=${encodeURIComponent(trackId)}`);
    // Words already here, or removed here on purpose, are left alone.
    if (ok(had) && (field(had.body, "source") === "off" || rowsOf(had, "lines").length > 0)) continue;
    const reply = had.status === 404 ? had : await deps.send("PUT", "/api/modules/lyrics/track", { trackId, text: file.lyrics });
    if (reply.status === 404) {
      notes.push("Lyrics were not copied. Turn the Lyrics module on and move again to add them.");
      return;
    }
    if (!ok(reply)) unread += 1;
  }
  if (unread > 0) notes.push(`Lyrics of ${unread} ${unread === 1 ? "song" : "songs"} could not be read.`);
}

/** The ids of a playlist's songs that are now here, in the old order when it had one. */
function songsOf(station: SourceStation, playlist: PlannedPlaylist, ids: ReadonlyMap<number, string>): string[] {
  const members = station.files.filter((file) => file.playlistIds.includes(playlist.sourceId)).map((file) => file.id);
  const order = station.orders.get(playlist.sourceId) ?? [];
  const inOrder = [...order.filter((id) => members.includes(id)), ...members.filter((id) => !order.includes(id))];
  return [...new Set(inOrder.map((id) => ids.get(id)).filter((id): id is string => id !== undefined))];
}

async function bringPlaylists(deps: MigrateDeps, station: SourceStation, ids: ReadonlyMap<number, string>, notes: Note[]): Promise<number> {
  const current = await deps.send("GET", "/api/admin/playlists");
  const limits = field(current.body, "limits") as Limits & { maxTracksPerChange: number };
  const have = new Map(rowsOf(current, "playlists").map((row) => [String(field(row, "name")), String(field(row, "id"))]));
  const plan = planPlaylists(station.playlists, limits);
  notes.push(...plan.notes);
  let count = 0;
  for (const [index, playlist] of plan.planned.entries()) {
    deps.progress("Playlists", index, plan.planned.length);
    let id = have.get(playlist.draft.name);
    if (id === undefined) {
      const reply = await deps.send("POST", "/api/admin/playlists/save", playlist.draft);
      const made = field(reply.body, "id");
      if (!ok(reply) || typeof made !== "string") {
        notes.push(`Playlist "${playlist.draft.name}" was not added.`);
        continue;
      }
      id = made;
      count += 1;
    }
    const songs = songsOf(station, playlist, ids);
    for (let at = 0; at < songs.length; at += limits.maxTracksPerChange) {
      const reply = await deps.send("POST", "/api/admin/playlists/tracks/add", { id, trackIds: songs.slice(at, at + limits.maxTracksPerChange) });
      if (ok(reply)) continue;
      notes.push(`Not every song was put in playlist "${playlist.draft.name}".`);
      break;
    }
  }
  return count;
}

async function setTimeZone(deps: MigrateDeps, timeZone: string | null, notes: Note[]): Promise<void> {
  if (timeZone === null) return;
  const settings = field((await deps.send("GET", "/api/admin/settings/station")).body, "settings");
  if (typeof settings !== "object" || settings === null || field(settings, "timeZone") === timeZone) return;
  if (deps.useTimeZone && ok(await deps.send("PUT", "/api/admin/settings/station", { ...settings, timeZone }))) return;
  notes.push(`Times were copied as written, but the old station's time zone is ${timeZone} and this station's is ${String(field(settings, "timeZone"))}. Check the Station settings.`);
}

export async function migrate(deps: MigrateDeps, station: SourceStation): Promise<Report> {
  const notes: Note[] = [];
  // First, so that every time copied afterwards means what it meant before.
  await setTimeZone(deps, station.timeZone, notes);
  const { ids, counts } = await bringSongs(deps, station.files, notes);
  await copyLyrics(deps, station.files, ids, notes);
  const playlists = await bringPlaylists(deps, station, ids, notes);
  deps.progress("DJs and times", 0, 0);
  const planned = planDjs(station.streamers, deps.today);
  const people = await bringPeople(deps.send, planned.djs);
  return { ...counts, playlists, accounts: people.accounts, shows: people.shows, notes: [...notes, ...planned.notes, ...people.notes, ...generalNotes(station)] };
}
