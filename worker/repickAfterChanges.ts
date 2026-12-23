import type { PlaylistRuntime } from "./routes/playlists";
import type { ScheduleRuntime } from "./routes/schedule";
import type { AutoDjRuntime } from "./routes/timeline";
import { logError } from "./http/log";

/**
 * The playlist and schedule changes, each followed by a new pick of what the Auto-DJ had lined up, so a change is heard
 * at once and a new show starts with its own music. Songs a DJ queued stay. A change that was refused picks nothing.
 */
export function repickingAfterChanges<P extends PlaylistRuntime, S extends ScheduleRuntime>(autoDj: Pick<AutoDjRuntime, "repick">, playlists: P, schedule: S): { playlists: P; schedule: S } {
  // The change is saved by now: failing to re-pick only means it is heard after the lined-up songs.
  const after = async <T>(outcome: T, changed: (outcome: T) => boolean): Promise<T> => {
    if (changed(outcome)) await autoDj.repick?.().catch((error: unknown) => logError("repick_failed", error));
    return outcome;
  };
  return {
    playlists: {
      ...playlists,
      save: async (...args: Parameters<PlaylistRuntime["save"]>) => after(await playlists.save(...args), (o) => o.result === "done"),
      delete: async (id: string) => after(await playlists.delete(id), (done) => done),
      addTracks: async (...args: Parameters<PlaylistRuntime["addTracks"]>) => after(await playlists.addTracks(...args), (o) => o.result === "done"),
      removeTracks: async (...args: Parameters<PlaylistRuntime["removeTracks"]>) => after(await playlists.removeTracks(...args), (o) => o === "done"),
      moveTrack: async (...args: Parameters<PlaylistRuntime["moveTrack"]>) => after(await playlists.moveTrack(...args), (o) => o === "done"),
    },
    schedule: {
      ...schedule,
      save: async (...args: Parameters<ScheduleRuntime["save"]>) => after(await schedule.save(...args), (o) => o.result === "saved"),
      remove: async (...args: Parameters<ScheduleRuntime["remove"]>) => after(await schedule.remove(...args), (o) => o === "done"),
    },
  };
}
