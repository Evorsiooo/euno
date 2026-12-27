import type { ModuleManifest } from "../types";

export const designListingsManifest: ModuleManifest = {
  id: "design-listings",
  schemaVersion: 1,
  version: "0.1.0",
  displayName: "Listings",
  description: "Bold condensed capitals, hard square edges and big pictures.",
  requires: [],
  capabilities: ["public.read"],
  needs: [],
  apiPrefix: "/api/modules/design-listings",
  uiSlots: [{ slotId: "public.design", componentId: "page", title: "Listings", order: 30 }],
};
