import type { ModuleManifest } from "../types";

export const lyricsManifest: ModuleManifest = {
  id: "lyrics",
  schemaVersion: 1,
  version: "1.0.0",
  displayName: "Lyrics",
  description: "Shows the words of the song playing. Songs without a file are looked up on lrclib.net.",
  requires: [],
  capabilities: ["public.read", "admin.manage"],
  needs: ["library.read"],
  connects: ["lrclib.net"],
  apiPrefix: "/api/modules/lyrics",
  uiSlots: [
    { slotId: "player.belowControls", componentId: "words", title: "Lyrics", order: 20 },
    { slotId: "library.track", componentId: "track", title: "Lyrics", order: 20 },
  ],
};
