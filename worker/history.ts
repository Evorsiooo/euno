import { logError } from "./http/log";
import { usageGate, type UsageCosts } from "./usageGate";
import { SqlPlayHistoryStore } from "../platform/adapters/history";
import type { PlayedTrack, PlayHistoryStore } from "../platform/contracts";
import { SETTINGS_GROUPS } from "../platform/settings";
import type { AppServices } from "./app";
import type { HistoryRuntime } from "./routes/history";

const DAY_MS = 86_400_000;

export interface PlayHistory extends HistoryRuntime {
  /** Notes tracks that were put on the timeline. Never throws: the music matters more than the list. */
  record(channelId: string, tracks: readonly PlayedTrack[]): Promise<void>;
  /** Notes what now comes after `afterUtcMs`, in place of what was noted before. Never throws. */
  replaceAfter(channelId: string, afterUtcMs: number, tracks: readonly PlayedTrack[]): Promise<void>;
  /** Notes a track the live desk made heard, once. Never throws. */
  heard(channelId: string, track: PlayedTrack): Promise<void>;
  /** Forgets the Auto-DJ tracks of a time the live desk covered. Never throws. */
  dropUnheard(channelId: string, fromUtcMs: number, toUtcMs: number): Promise<void>;
}

interface HistoryDeps {
  readonly store: PlayHistoryStore;
  readonly settings: () => Promise<{ readonly retentionDays: number; readonly listPageSize: number; readonly publicRecentCount: number }>;
  readonly now: () => number;
  /** Asked before played tracks are written down. */
  readonly busy?: (costs: UsageCosts) => Promise<boolean>;
}

export function makePlayHistory(deps: HistoryDeps): PlayHistory {
  return {
    async record(channelId, tracks) {
      try {
        // The history is the first thing to go when the database is near its limit: the station plays without it.
        if ((await deps.busy?.({ "db.rows_written": tracks.length })) === true) return;
        const { retentionDays } = await deps.settings();
        await deps.store.record(channelId, tracks, deps.now() - retentionDays * DAY_MS);
      } catch (error) {
        logError("history_record_error", error);
      }
    },
    async replaceAfter(channelId, afterUtcMs, tracks) {
      try {
        await deps.store.replaceAfter(channelId, afterUtcMs, tracks);
      } catch (error) {
        logError("history_record_error", error);
      }
    },
    async heard(channelId, track) {
      try {
        await deps.store.recordHeard(channelId, track);
      } catch (error) {
        logError("history_record_error", error);
      }
    },
    async dropUnheard(channelId, fromUtcMs, toUtcMs) {
      try {
        await deps.store.dropUnheard(channelId, fromUtcMs, toUtcMs);
      } catch (error) {
        logError("history_record_error", error);
      }
    },
    async recent(channelId) {
      const { publicRecentCount } = await deps.settings();
      return deps.store.list({ channelId, includeJingles: false, beforeUtcMs: deps.now() + 1, limit: publicRecentCount });
    },
    async list(query) {
      const { listPageSize } = await deps.settings();
      // Tracks already on the timeline but not started yet are not history.
      const rows = await deps.store.list({
        channelId: query.channelId,
        includeJingles: query.includeJingles,
        ...(query.fromUtcMs === undefined ? {} : { fromUtcMs: query.fromUtcMs }),
        beforeUtcMs: Math.min(query.toUtcMs ?? Number.MAX_SAFE_INTEGER, deps.now() + 1),
        limit: listPageSize + 1,
      });
      return { tracks: rows.slice(0, listPageSize), more: rows.length > listPageSize };
    },
  };
}

export function createPlayHistory(services: AppServices): PlayHistory {
  return makePlayHistory({
    store: new SqlPlayHistoryStore(services.usage.database),
    now: () => Date.now(),
    busy: usageGate(services.usage),
    settings: async () => {
      try {
        return (await services.settings?.get("history")) ?? SETTINGS_GROUPS.history.defaults;
      } catch {
        return SETTINGS_GROUPS.history.defaults;
      }
    },
  });
}
