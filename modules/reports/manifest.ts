import type { ModuleManifest } from "../types";

/** Listeners report a problem with the sound, the mix or a track; the admin reads and answers them (features.md). */
export const reportsModuleManifest: ModuleManifest = {
  id: "reports",
  schemaVersion: 1,
  version: "1.0.0",
  displayName: "Reports",
  description: "Lets listeners report a problem with what they hear.",
  requires: [],
  capabilities: ["public.write", "admin.manage"],
  needs: ["library.read"],
  apiPrefix: "/api/modules/reports",
  uiSlots: [
    { slotId: "player.belowControls", componentId: "report", title: "Something wrong?", order: 90 },
    { slotId: "replay.details", componentId: "report", title: "Something wrong?", order: 90 },
    { slotId: "admin.listeners", componentId: "list", title: "Reports", order: 20 },
  ],
};
