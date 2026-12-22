import type { PublisherLoader } from "./types";

/** Each provider's library is loaded only when a join for it arrives. */
export const loadPublisher: PublisherLoader = async (clientKind) => {
  if (clientKind === "livekit") return (await import("./livekit")).loadLiveKitPublisher();
  if (clientKind === "daily") return (await import("./daily")).loadDailyPublisher();
  if (clientKind === "cloudflare-realtimekit") return (await import("./realtimekit")).loadRealtimeKitPublisher();
  return null;
};
