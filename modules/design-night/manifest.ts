import type { ModuleManifest } from "../types";

export const designNightManifest: ModuleManifest = {
  id: "design-night",
  schemaVersion: 1,
  version: "0.1.0",
  displayName: "Night line",
  description: "Black and monospace: the day runs down one line, with a glowing Play.",
  requires: [],
  capabilities: ["public.read"],
  needs: [],
  apiPrefix: "/api/modules/design-night",
  uiSlots: [{ slotId: "public.design", componentId: "page", title: "Night line", order: 20 }],
};
