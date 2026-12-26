import type { ModuleManifest } from "../types";

export const webhooksManifest: ModuleManifest = {
  id: "webhooks",
  schemaVersion: 1,
  version: "1.0.0",
  displayName: "Webhooks",
  description: "Tells Discord or another service what the station is doing.",
  requires: [],
  capabilities: ["admin.manage"],
  needs: ["library.read", "queue"],
  connects: ["*"],
  apiPrefix: "/api/modules/webhooks",
  uiSlots: [{ slotId: "admin.tab", componentId: "hooks", title: "Addresses", order: 10 }],
};
