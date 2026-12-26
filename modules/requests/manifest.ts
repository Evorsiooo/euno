import type { ModuleManifest } from "../types";

export const requestsManifest: ModuleManifest = {
  id: "requests",
  schemaVersion: 1,
  version: "1.0.0",
  displayName: "Song requests",
  description: "Listeners ask for songs from the playlists you choose.",
  requires: [],
  capabilities: ["public.write", "studio.panel", "admin.manage"],
  needs: ["library.read", "queue"],
  apiPrefix: "/api/modules/requests",
  uiSlots: [
    { slotId: "station.homeBlock", componentId: "ask", title: "Requests", order: 10 },
    { slotId: "studio.panel", componentId: "waiting", title: "Requests", order: 10 },
    { slotId: "admin.tab", componentId: "playlists", title: "Playlists open to requests", order: 10 },
  ],
};
