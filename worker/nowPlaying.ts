import { logError } from "./http/log";
import { SqlNowPlayingStore } from "../platform/adapters/nowPlaying";
import { SERVER_GROUP } from "../platform/settings";
import type { AppServices } from "./app";
import type { DeskAir } from "./routes/studioNotes";
import type { NowPlayingRuntime } from "./routes/nowPlaying";
import type { AutoDjRuntime } from "./routes/timeline";

/** Builds the now-playing runtime: the snapshot store on the app database and the cache times from the `server` settings. */
export function createNowPlayingRuntime(services: AppServices, autoDj?: AutoDjRuntime, desk?: DeskAir): NowPlayingRuntime {
  return {
    ...(desk === undefined ? {} : { desk: desk.nowPlaying }),
    refresh: async (channelId) => {
      try {
        await autoDj?.refresh(channelId);
      } catch (error) {
        // The last written row is still a fair answer.
        logError("auto_dj_refresh_error", error);
      }
    },
    store: new SqlNowPlayingStore(services.usage.database),
    server: async () => {
      try {
        return (await services.settings?.get("server")) ?? SERVER_GROUP.defaults;
      } catch {
        return SERVER_GROUP.defaults;
      }
    },
  };
}
