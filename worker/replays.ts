import { occurrencesBetween } from "../core/schedule";
import { logError } from "./http/log";
import { SqlPlayHistoryStore } from "../platform/adapters/history";
import { SqlReplayStore } from "../platform/adapters/replays";
import { SqlScheduleStore } from "../platform/adapters/schedule";
import type { PlayHistoryStore, Replay, ReplayTrack } from "../platform/contracts";
import { SETTINGS_GROUPS, STUDIO_LEASE_GROUP, type SettingsOf } from "../platform/settings";
import type { AppServices } from "./app";
import type { ReplayRuntime, ShowStart } from "./routes/replays";

/** How far before a show a track may have started and still be playing when it begins. */
const LONGEST_TRACK_MS = 86_400_000;

interface ReplayDeps {
  readonly store: SqlReplayStore;
  readonly history: Pick<PlayHistoryStore, "list">;
  readonly settings: () => Promise<SettingsOf<"replays">>;
  /** How long a DJ's lease lasts unrenewed: after that long with no sign of them the show is over. */
  readonly leaseSeconds: () => Promise<number>;
  readonly name: (userId: string) => Promise<string>;
  readonly now: () => number;
  readonly newId: () => string;
  /** The title of the scheduled show on at that moment, or "". */
  readonly scheduledTitle?: (channelId: string, atUtcMs: number) => Promise<string>;
}

/** A show's record must never stop the show: every step of keeping it only logs its failure. */
async function quietly(work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    logError("replay_record_error", error);
  }
}

export function makeReplays(deps: ReplayDeps): ReplayRuntime {
  /** The name of the show the schedule has on now, or nothing. A schedule that cannot be read never stops a recording. */
  const scheduled = async (channelId: string): Promise<string> => (await deps.scheduledTitle?.(channelId, deps.now()).catch(() => "")) ?? "";

  async function tracksOf(replay: Replay, endedAtUtcMs: number): Promise<readonly ReplayTrack[]> {
    const { maxTracks } = await deps.settings();
    const rows = await deps.history.list({
      channelId: replay.channelId,
      fromUtcMs: replay.startedAtUtcMs - LONGEST_TRACK_MS,
      beforeUtcMs: endedAtUtcMs,
      includeJingles: true,
      limit: maxTracks + 1,
    });
    return rows
      .filter((row) => row.startedAtUtcMs + row.durationMs > replay.startedAtUtcMs)
      .reverse()
      .slice(0, maxTracks)
      .map((row) => ({ atMs: row.startedAtUtcMs - replay.startedAtUtcMs, trackId: row.trackId, title: row.title, artist: row.artist, durationMs: row.durationMs, isJingle: row.isJingle }));
  }

  const finish = async (replay: Replay, endedAtUtcMs: number): Promise<void> => deps.store.close(replay.id, endedAtUtcMs, await tracksOf(replay, endedAtUtcMs));
  const lapseMs = async (): Promise<number> => 2 * (await deps.leaseSeconds()) * 1_000;

  const ended = (channelId: string): Promise<void> =>
    quietly(async () => {
      // A show nobody was left on ended when its DJ was last there, not now.
      const [now, lapse] = [deps.now(), await lapseMs()];
      for (const replay of await deps.store.open(channelId)) await finish(replay, now - replay.seenAtUtcMs > lapse ? replay.seenAtUtcMs : now);
    });

  return {
    async started(show: ShowStart) {
      // Whatever was still open on the channel is over, whether or not this show is kept.
      await ended(show.channelId);
      await quietly(async () => {
        if (!(await deps.settings()).recordShows) return;
        await deps.store.add({ id: deps.newId(), channelId: show.channelId, hostUserId: show.userId, hostName: await deps.name(show.userId), title: show.title || (await scheduled(show.channelId)), startedAtUtcMs: deps.now() });
      });
    },
    ended,
    async desk(channelId, seq, atUtcMs, event) {
      await quietly(async () => {
        const { maxDeskEvents } = await deps.settings();
        for (const replay of await deps.store.open(channelId)) await deps.store.addDesk(replay.id, seq, { ...event, atMs: Math.max(0, atUtcMs - replay.startedAtUtcMs) }, maxDeskEvents);
      });
    },
    seen: (channelId, userId) => quietly(() => deps.store.seen(channelId, userId, deps.now())),
    async closeLapsed(channelId) {
      const [now, lapse] = [deps.now(), await lapseMs()];
      for (const replay of await deps.store.open(channelId)) if (now - replay.seenAtUtcMs > lapse) await finish(replay, replay.seenAtUtcMs);
    },
    settings: deps.settings,
    list: (channelId, hostUserId, limit, beforeUtcMs) => deps.store.list(channelId, hostUserId, limit, beforeUtcMs),
    get: (id) => deps.store.get(id),
    edit: (id, edit) => deps.store.edit(id, edit),
    remove: (id) => deps.store.remove(id),
  };
}

export function createReplays(services: AppServices, name: (userId: string) => Promise<string>): ReplayRuntime {
  return makeReplays({
    store: new SqlReplayStore(services.usage.database),
    history: new SqlPlayHistoryStore(services.usage.database),
    scheduledTitle: async (channelId, atUtcMs) => {
      const timeZone = (await services.settings?.get("station"))?.timeZone ?? SETTINGS_GROUPS.station.defaults.timeZone;
      const { maxDurationMinutes } = (await services.settings?.get("schedule")) ?? SETTINGS_GROUPS.schedule.defaults;
      const { shows } = await new SqlScheduleStore(services.usage.database).read(channelId);
      const [onAir] = occurrencesBetween(shows, timeZone, atUtcMs, atUtcMs + 1, maxDurationMinutes);
      return shows.find((show) => show.id === onAir?.showId)?.title ?? "";
    },
    settings: async () => (await services.settings?.get("replays")) ?? SETTINGS_GROUPS.replays.defaults,
    leaseSeconds: async () => ((await services.settings?.get("studioLease")) ?? STUDIO_LEASE_GROUP.defaults).defaultTtlSeconds,
    name,
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
  });
}
