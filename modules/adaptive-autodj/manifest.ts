import type { ModuleManifest } from "../types";

export const adaptiveAutoDjManifest: ModuleManifest = {
  id: "adaptive-autodj",
  schemaVersion: 1,
  version: "1.0.0",
  displayName: "Smarter Auto-DJ",
  description: "The Auto-DJ picks liked songs more often and disliked ones less, most of all in the hours when most people listen.",
  requires: ["reactions", "analytics"],
  capabilities: ["admin.manage"],
  needs: ["autodj"],
  apiPrefix: "/api/modules/adaptive-autodj",
  uiSlots: [],
};
