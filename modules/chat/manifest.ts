import type { ModuleManifest } from "../types";

/** A public text chat, read by asking every few seconds (ADR 0001): listeners write, DJs delete and mute. */
export const chatModuleManifest: ModuleManifest = {
  id: "chat",
  schemaVersion: 1,
  version: "1.0.0",
  displayName: "Chat",
  description: "Lets listeners and DJs write to each other.",
  requires: [],
  capabilities: ["public.read", "public.write", "studio.panel", "admin.manage"],
  needs: ["people.names"],
  appCalls: ["/api/auth/session"],
  apiPrefix: "/api/modules/chat",
  uiSlots: [
    { slotId: "station.homeBlock", componentId: "listener", title: "Chat", order: 30 },
    { slotId: "studio.panel", componentId: "studio", title: "Chat", order: 30 },
    { slotId: "admin.listeners", componentId: "muted", title: "Muted in chat", order: 40 },
  ],
};
