import type { ModuleManifest } from "../types";

/**
 * A small working module to copy (ADR 0005). It is not in `modules/server.ts` or `client.ts`,
 * so it never ships; the tests run it. See README.md beside this file.
 */
export const templateModuleManifest: ModuleManifest = {
  id: "template",
  schemaVersion: 1,
  version: "0.1.0",
  displayName: "Example",
  description: "Lets listeners send one short note.",
  requires: [],
  capabilities: ["public.write"],
  needs: [],
  apiPrefix: "/api/modules/template",
  uiSlots: [{ slotId: "station.homeBlock", componentId: "note-box", title: "Send a note", order: 100 }],
};
