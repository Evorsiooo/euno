import type { DriverLoader } from "../driver";

/**
 * Finds the browser driver for a provider's `clientKind`. Only LiveKit has one so far; for the others the loader answers
 * `null`, and the client then shows the generic "voice unavailable" state while the music keeps playing.
 * Each library is loaded with a dynamic import, only when a join for it arrives.
 */
export const loadListenerDriver: DriverLoader = async (clientKind) => {
  if (clientKind === "livekit") {
    const { loadLiveKitDriver } = await import("./livekit");
    return loadLiveKitDriver();
  }
  return null;
};
