import type { ModuleManifest } from "../types";

/** Listeners ask to speak in a live show; the DJ puts them on air, mutes them and ends the call (features.md). */
export const callInsModuleManifest: ModuleManifest = {
  id: "call-ins",
  schemaVersion: 1,
  version: "1.0.0",
  displayName: "Call-ins",
  description: "Lets listeners call a live show. Needs live voice.",
  requires: [],
  capabilities: ["public.write", "studio.panel"],
  needs: ["voice"],
  apiPrefix: "/api/modules/call-ins",
  uiSlots: [
    { slotId: "station.homeBlock", componentId: "caller", title: "Call the show", order: 20 },
    { slotId: "studio.onair", componentId: "desk", title: "Calls", order: 20 },
  ],
};
