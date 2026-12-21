import type { DriverLoader } from "../driver";

/**
 * Finds the browser driver for a provider's `clientKind`. For a kind this browser has no driver for, the loader answers
 * `null`, and the client then shows the generic "voice unavailable" state while the music keeps playing.
 * Each library is loaded with a dynamic import, only when a join for it arrives.
 */
export const loadListenerDriver: DriverLoader = async (clientKind) => {
  if (clientKind === "livekit") {
    const { loadLiveKitDriver } = await import("./livekit");
    return loadLiveKitDriver();
  }
  if (clientKind === "daily") {
    const { loadDailyDriver } = await import("./daily");
    return loadDailyDriver();
  }
  if (clientKind === "cloudflare-realtimekit") {
    const { loadRealtimeKitDriver } = await import("./realtimekit");
    return loadRealtimeKitDriver();
  }
  return null;
};
