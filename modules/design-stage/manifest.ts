import type { ModuleManifest } from "../types";

export const designStageManifest: ModuleManifest = {
  id: "design-stage",
  schemaVersion: 1,
  version: "0.1.0",
  displayName: "Stage",
  description: "A full screen of your colour with the player in the middle, then everything else below.",
  requires: [],
  capabilities: ["public.read"],
  needs: [],
  apiPrefix: "/api/modules/design-stage",
  uiSlots: [{ slotId: "public.design", componentId: "page", title: "Stage", order: 10 }],
};
