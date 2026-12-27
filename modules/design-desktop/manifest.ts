import type { ModuleManifest } from "../types";

export const designDesktopManifest: ModuleManifest = {
  id: "design-desktop",
  schemaVersion: 1,
  version: "0.1.0",
  displayName: "Desktop",
  description: "A playful retro computer: windows, pixel lettering and a dock.",
  requires: [],
  capabilities: ["public.read"],
  needs: [],
  apiPrefix: "/api/modules/design-desktop",
  uiSlots: [{ slotId: "public.design", componentId: "page", title: "Desktop", order: 40 }],
};
