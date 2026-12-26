import type { ModuleManifest } from "../types";

export const importersManifest: ModuleManifest = {
  id: "importers",
  schemaVersion: 1,
  version: "1.0.0",
  displayName: "Import",
  description: "Add music from other programs, with access keys for an upload service.",
  requires: [],
  capabilities: ["admin.manage"],
  needs: ["library.add"],
  connects: ["*"],
  appCalls: ["/api/admin/users", "/api/admin/schedule", "/api/admin/schedule/save", "/api/admin/settings/schedule", "/api/auth/rules", "/api/admin/library", "/api/admin/library/edit", "/api/admin/playlists", "/api/admin/playlists/save", "/api/admin/playlists/tracks/add", "/api/admin/settings/station", "/api/modules/lyrics/track"],
  apiPrefix: "/api/modules/importers",
  uiSlots: [
    { slotId: "admin.tab", componentId: "move", title: "Move from AzuraCast", order: 10 },
    { slotId: "admin.tab", componentId: "keys", title: "Access keys", order: 20 },
  ],
};
