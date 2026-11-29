import type { ModuleManifest } from "../types";

/**
 * Starter `ModuleManifest` template for optional features (ADR 0005).
 *
 * Copy this directory to `modules/<your-module>/` and register its manifest in
 * `modules/registry.ts`. Never place core playback, scheduling, upload/Prepare,
 * Live Studio, auth, quota safety, or storage/DB provider pooling inside `modules/`.
 */
export const templateModuleManifest: ModuleManifest = {
  id: "_template",
  schemaVersion: 1,
  version: "0.1.0",
  displayName: "Example Optional Module",
  description: "Starter template demonstrating versioned module registration.",
  capabilities: ["public.read"],
  apiPrefix: "/api/modules/_template",
  navItems: [],
  uiSlots: [],
};
