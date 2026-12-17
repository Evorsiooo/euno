import { SqlNowPlayingStore } from "../platform/adapters/nowPlaying";
import { SERVER_GROUP } from "../platform/settings";
import type { AppServices } from "./app";
import type { NowPlayingRuntime } from "./routes/nowPlaying";

/** Builds the now-playing runtime: the snapshot store on the app database and the cache times from the `server` settings. */
export function createNowPlayingRuntime(services: AppServices): NowPlayingRuntime {
  return {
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
