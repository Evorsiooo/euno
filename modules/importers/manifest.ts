import type { ModuleManifest } from "../types";

export const importersManifest: ModuleManifest = {
  id: "importers",
  schemaVersion: 1,
  version: "1.0.0",
  displayName: "Import",
  description: "Add music from other programs, with access keys for an upload service.",
  requires: [],
  capabilities: ["admin.manage", "library.add"],
  apiPrefix: "/api/modules/importers",
  uiSlots: [
    { slotId: "admin.tab", componentId: "move", title: "Move from AzuraCast", order: 10 },
    { slotId: "admin.tab", componentId: "keys", title: "Access keys", order: 20 },
  ],
};
