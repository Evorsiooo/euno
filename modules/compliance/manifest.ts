import type { ModuleManifest } from "../types";

export const complianceManifest: ModuleManifest = {
  id: "compliance",
  schemaVersion: 1,
  version: "1.0.0",
  displayName: "Legal",
  description: "Limits how often one artist or album may play, makes play reports for royalty societies and takes songs off the air.",
  requires: ["analytics"],
  capabilities: ["admin.manage"],
  apiPrefix: "/api/modules/compliance",
  uiSlots: [
    { slotId: "library.track", componentId: "rights", title: "Rights", order: 50 },
    { slotId: "admin.tab", componentId: "reports", title: "Limits and reports", order: 10 },
  ],
};
