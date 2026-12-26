import type { ModuleManifest } from "../types";

export const analyticsManifest: ModuleManifest = {
  id: "analytics",
  schemaVersion: 1,
  version: "1.0.0",
  displayName: "Listener figures",
  description: "Counts how many people listen, for how long and from which parts of the world. It keeps no names or addresses.",
  requires: [],
  capabilities: ["public.write", "admin.manage"],
  needs: [],
  apiPrefix: "/api/modules/analytics",
  uiSlots: [{ slotId: "admin.listeners", componentId: "report", title: "Listening", order: 10 }],
};
