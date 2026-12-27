import {
  airsOn,
  checkRule,
  dateOfDayNumber,
  dayNumber,
  dayNumberAt,
  findConflict,
  nextSlot,
  onSameShow,
  occurrencesBetween,
  startOfLocalDay,
  wallClockToUtc,
  type ShowRepeat,
  type ShowRule,
} from "../core";
import { SqlUserStore } from "../platform/adapters/auth";
import { SqlPlaylistStore } from "../platform/adapters/playlists";
import { SqlScheduleStore } from "../platform/adapters/schedule";
import type { ScheduleStore, StoredShow, UserRole } from "../platform/contracts";
import { SETTINGS_GROUPS } from "../platform/settings";
import type { AppServices } from "./app";
import type { PictureService } from "./images";
import type { AdminShow, PublicSchedule, SaveShowInput, ScheduleRuntime } from "./routes/schedule";

interface ScheduleSettings {
  readonly maxShows: number;
  readonly maxTitleLength: number;
  readonly maxDescriptionLength: number;
  readonly maxDjsPerShow: number;
  readonly maxSkipDates: number;
  readonly minDurationMinutes: number;
  readonly maxDurationMinutes: number;
  readonly conflictCheckDays: number;
  readonly publicWindowDays: number;
  readonly publicMaxShows: number;
  readonly saveAttempts: number;
  readonly earlyStartMinutes: number;
  readonly lateFinishMinutes: number;
  readonly endWarningMinutes: number;
}

interface ScheduleDeps {
  readonly store: ScheduleStore;
  readonly settings: () => Promise<ScheduleSettings>;
  readonly timeZone: () => Promise<string>;
  /** The account behind an id, or null when it is gone. */
  readonly describe: (userId: string) => Promise<{ readonly username: string; readonly role: UserRole } | null>;
  readonly playlistExists: (playlistId: string) => Promise<boolean>;
  /** Everyone who may be put on a show. */
  readonly hosts: () => Promise<readonly { readonly id: string; readonly username: string }[]>;
  /** Show artwork. Null when no storage is set up. */
  readonly pictures: Pick<PictureService, "urls" | "remove"> | null;
  readonly now: () => number;
  readonly newId: () => string;
}

const CAN_HOST: readonly UserRole[] = ["admin", "manager", "dj"];
/** How many accounts one read takes; every page is read. */
const HOSTS_PAGE = 200;

/** Whether the text and counts of a show fit the admin's limits. */
function fits(title: string, description: string, djIds: readonly string[], skipDates: readonly string[], settings: ScheduleSettings): boolean {
  return (
    title.length > 0 &&
    title.length <= settings.maxTitleLength &&
    description.length <= settings.maxDescriptionLength &&
    djIds.length <= settings.maxDjsPerShow &&
    skipDates.length <= settings.maxSkipDates
  );
}

/**
 * What is left of a repeating show after the admin removes one date or all later dates: the changed show, or null when
 * nothing is left. `"invalid"` when the date is missing or the skip list would grow past its limit.
 */
function afterRemoval(show: StoredShow, scope: "one" | "later", date: string | undefined, maxSkipDates: number): StoredShow | null | "invalid" {
  const day = date === undefined ? null : dayNumber(date);
  if (date === undefined || day === null) return "invalid";
  if (scope === "one") {
    if (!airsOn(show, date)) return "invalid";
    const skipDates = [...new Set([...show.skipDates, date])].sort();
    return skipDates.length > maxSkipDates ? "invalid" : { ...show, skipDates };
  }
  // Never later than it already ends: that would bring ended dates back without an overlap check.
  const last = Math.min(day - 1, show.untilDate === null ? day - 1 : (dayNumber(show.untilDate) ?? day - 1));
  return last >= (dayNumber(show.startDate) ?? day) ? { ...show, untilDate: dateOfDayNumber(last) } : null;
}

/** Whether a show can still air, from yesterday on (a late one may run past midnight). Finished ones do not count toward the limit. */
function stillAirs(show: StoredShow, today: number): boolean {
  const last = show.repeat === "none" ? dayNumber(show.startDate) : show.untilDate === null ? null : dayNumber(show.untilDate);
  return last === null || last >= today - 1;
}

/** Whether this save would add a show that can still air when the limit is reached. Bringing a finished one back counts. */
function overLimit(shows: readonly StoredShow[], before: StoredShow | null, after: Pick<StoredShow, "repeat" | "startDate" | "untilDate">, today: number, most: number): boolean {
  const adds = before === null || (!stillAirs(before, today) && stillAirs({ ...before, ...after }, today));
  return adds && shows.filter((show) => stillAirs(show, today)).length >= most;
}

function findShow(shows: readonly StoredShow[], id: string | undefined): StoredShow | null {
  return id === undefined ? null : (shows.find((show) => show.id === id) ?? null);
}

/** The artwork address of each show that has one. A failure to read them only leaves the pictures out. */
async function artworkOf(pictures: ScheduleDeps["pictures"], ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
  try {
    return (await pictures?.urls("show", ids)) ?? new Map();
  } catch {
    return new Map();
  }
}

/** Builds the schedule runtime from its parts. Kept apart from the host wiring so tests can use fakes. */
export function makeScheduleRuntime(deps: ScheduleDeps): ScheduleRuntime {
  const names = async (ids: readonly string[]): Promise<Map<string, { username: string; role: UserRole } | null>> => {
    const found = new Map<string, { username: string; role: UserRole } | null>();
    for (const id of new Set(ids)) found.set(id, await deps.describe(id));
    return found;
  };

  const retryWrite = async (attempt: (revision: number, shows: readonly StoredShow[]) => Promise<"done" | "stop" | "changed">): Promise<"done" | "stop" | "busy"> => {
    const { saveAttempts } = await deps.settings();
    for (let tries = 0; tries < saveAttempts; tries += 1) {
      const snapshot = await deps.store.read();
      const outcome = await attempt(snapshot.revision, snapshot.shows);
      if (outcome !== "changed") return outcome;
    }
    return "busy";
  };

  return {
    async admin() {
      const [timeZone, snapshot] = await Promise.all([deps.timeZone(), deps.store.read()]);
      const people = await names(snapshot.shows.flatMap((show) => show.djIds));
      const artwork = await artworkOf(deps.pictures, snapshot.shows.map((show) => show.id));
      const shows: AdminShow[] = snapshot.shows.map((show) => ({
        id: show.id,
        title: show.title,
        description: show.description,
        djs: show.djIds.flatMap((id) => {
          const person = people.get(id);
          return person === null || person === undefined ? [] : [{ id, username: person.username }];
        }),
        startDate: show.startDate,
        startTime: show.startTime,
        durationMinutes: show.durationMinutes,
        repeat: show.repeat,
        untilDate: show.untilDate,
        skipDates: show.skipDates,
        playlistId: show.playlistId,
        artworkUrl: artwork.get(show.id) ?? null,
      }));
      // The names the show form offers. Sent from here so that whoever may edit the schedule needs no right to the accounts.
      const hosts = (await deps.hosts()).map(({ id, username }) => ({ id, username })).sort((a, b) => a.username.localeCompare(b.username));
      return { timeZone, shows, people: hosts };
    },

    async save(input: SaveShowInput) {
      const settings = await deps.settings();
      const title = input.title.trim();
      const description = input.description.trim();
      const djIds = [...new Set(input.djIds)];
      const skipDates = [...new Set(input.skipDates)].sort();
      const shape = { startDate: input.startDate, startTime: input.startTime, durationMinutes: input.durationMinutes, repeat: input.repeat, untilDate: input.untilDate, skipDates };
      if (!fits(title, description, djIds, skipDates, settings) || checkRule(shape, settings) !== null) return { result: "invalid" };
      const people = await names(djIds);
      if (djIds.some((id) => !CAN_HOST.includes(people.get(id)?.role ?? "listener"))) return { result: "invalid" };
      const playlistId = input.playlistId ?? null;
      if (playlistId !== null && !(await deps.playlistExists(playlistId))) return { result: "invalid" };
      const timeZone = await deps.timeZone();
      let outcome: { result: "saved"; id: string } | { result: "conflict"; conflict: { showId: string; title: string; startUtcMs: number } } | { result: "not_found" } | { result: "invalid" } =
        { result: "invalid" };
      const done = await retryWrite(async (revision, shows) => {
        const before = findShow(shows, input.id);
        const today = dayNumberAt(deps.now(), timeZone);
        const full = overLimit(shows, before, shape, today, settings.maxShows);
        if (before === null && (input.id !== undefined || full)) {
          outcome = { result: input.id === undefined ? "invalid" : "not_found" };
          return "stop";
        }
        if (full) return "stop";
        const origin = before === null ? { id: deps.newId(), createdAtUtcMs: deps.now() } : before;
        const rule: ShowRule = { id: origin.id, title, description, djIds, ...shape };
        const clash = findConflict(rule, shows, timeZone, settings.conflictCheckDays, settings.maxDurationMinutes, today);
        if (clash !== null) {
          outcome = { result: "conflict", conflict: { showId: clash.showId, title: findShow(shows, clash.showId)?.title ?? "", startUtcMs: clash.startUtcMs } };
          return "stop";
        }
        const saved = await deps.store.save({ ...rule, playlistId, createdAtUtcMs: origin.createdAtUtcMs }, revision);
        if (!saved) return "changed";
        outcome = { result: "saved", id: rule.id };
        return "done";
      });
      return done === "busy" ? { result: "busy" } : outcome;
    },

    async remove(input) {
      const { maxSkipDates } = await deps.settings();
      let result: "done" | "not_found" | "invalid" = "not_found";
      let gone = false;
      const done = await retryWrite(async (revision, shows) => {
        const show = shows.find((candidate) => candidate.id === input.id);
        if (show === undefined) return "stop";
        const wholeShow = input.scope === "all" || show.repeat === "none";
        const kept = wholeShow ? null : afterRemoval(show, input.scope === "one" ? "one" : "later", input.date, maxSkipDates);
        if (kept === "invalid") {
          result = "invalid";
          return "stop";
        }
        const written = kept === null ? await deps.store.remove(show.id, revision) : await deps.store.save(kept, revision);
        if (!written) return "changed";
        result = "done";
        gone = kept === null;
        return "done";
      });
      if (done === "done" && gone) await deps.pictures?.remove("show", input.id);
      return done === "busy" ? "busy" : result;
    },

    async slot(userId) {
      const [settings, timeZone, snapshot] = await Promise.all([deps.settings(), deps.timeZone(), deps.store.read()]);
      const nowUtcMs = deps.now();
      const found = nextSlot(snapshot.shows, timeZone, userId, nowUtcMs, { ...settings, horizonDays: settings.conflictCheckDays });
      return { nowUtcMs, timeZone, open: found !== null && found.opensAtUtcMs <= nowUtcMs, slot: found, warnMinutes: settings.endWarningMinutes };
    },

    async sharesShow(userId, hostId) {
      const [settings, timeZone, snapshot] = await Promise.all([deps.settings(), deps.timeZone(), deps.store.read()]);
      return onSameShow(snapshot.shows, timeZone, userId, hostId, deps.now(), { ...settings, horizonDays: settings.conflictCheckDays });
    },

    async publicSchedule(): Promise<PublicSchedule> {
      const [settings, timeZone, snapshot] = await Promise.all([deps.settings(), deps.timeZone(), deps.store.read()]);
      const now = deps.now();
      const fromUtcMs = startOfLocalDay(now, timeZone);
      const windowEnd = wallClockToUtc(dayNumberAt(now, timeZone) + settings.publicWindowDays, 0, timeZone);
      const all = occurrencesBetween(snapshot.shows, timeZone, fromUtcMs, windowEnd, settings.maxDurationMinutes);
      const list = all.slice(0, settings.publicMaxShows);
      const firstLeftOut = all[settings.publicMaxShows];
      const toUtcMs = firstLeftOut?.startUtcMs ?? windowEnd;
      const byId = new Map(snapshot.shows.map((show) => [show.id, show]));
      const people = await names(list.flatMap((o) => byId.get(o.showId)?.djIds ?? []));
      const artwork = await artworkOf(deps.pictures, list.map((o) => o.showId));
      const shows = list.flatMap((o) => {
        const show = byId.get(o.showId);
        if (show === undefined) return [];
        const hosts = show.djIds.flatMap((id) => {
          const person = people.get(id);
          return person === null || person === undefined ? [] : [person.username];
        });
        return [{ showId: show.id, title: show.title, description: show.description, hosts, artworkUrl: artwork.get(show.id) ?? null, startUtcMs: o.startUtcMs, endUtcMs: o.endUtcMs }];
      });
      return { serverTimeUtcMs: now, timeZone, fromUtcMs, toUtcMs, cut: firstLeftOut !== undefined, shows };
    },
  };
}

/** Wires the schedule to the app's own database and settings. */
export function createScheduleRuntime(services: AppServices, describe: ScheduleDeps["describe"], pictures: ScheduleDeps["pictures"]): ScheduleRuntime {
  return makeScheduleRuntime({
    store: new SqlScheduleStore(services.usage.database),
    settings: async () => {
      try {
        return (await services.settings?.get("schedule")) ?? SETTINGS_GROUPS.schedule.defaults;
      } catch {
        return SETTINGS_GROUPS.schedule.defaults;
      }
    },
    // No fallback: checking or showing times in the wrong zone would be worse than failing the request.
    timeZone: async () => (await services.settings?.get("station"))?.timeZone ?? SETTINGS_GROUPS.station.defaults.timeZone,
    describe,
    pictures,
    hosts: async () => {
      const users = new SqlUserStore(services.usage.database);
      const found: { id: string; username: string }[] = [];
      for (const role of CAN_HOST) {
        let afterUsername: string | undefined;
        for (;;) {
          const page = await users.list({ role, limit: HOSTS_PAGE, ...(afterUsername === undefined ? {} : { afterUsername }) });
          found.push(...page.map(({ id, username }) => ({ id, username })));
          if (page.length < HOSTS_PAGE) break;
          afterUsername = page.at(-1)!.username;
        }
      }
      return found;
    },
    playlistExists: async (id) => (await new SqlPlaylistStore(services.usage.database).get(id)) !== null,
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
  });
}

export type { ShowRepeat };
