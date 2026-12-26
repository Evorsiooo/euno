import type { ModuleManifest } from "../types";

export const reactionsManifest: ModuleManifest = {
  id: "reactions",
  schemaVersion: 1,
  version: "1.0.0",
  displayName: "Likes",
  description: "Listeners like or dislike a track or a replay. You see the counts in the Library.",
  requires: [],
  capabilities: ["public.write"],
  needs: ["library.read"],
  apiPrefix: "/api/modules/reactions",
  uiSlots: [
    { slotId: "player.belowControls", componentId: "vote", title: "This track", order: 10 },
    { slotId: "replay.details", componentId: "vote", title: "This replay", order: 10 },
    { slotId: "library.track", componentId: "counts", title: "Likes", order: 10 },
  ],
};
