import type { ModuleManifest } from "../types";

export const mcpManifest = {
  id: "mcp",
  schemaVersion: 1,
  version: "1.0.0",
  displayName: "AI control",
  description: "Let an AI app such as Claude or ChatGPT run the station for you, with the rights of your account.",
  requires: [],
  capabilities: ["admin.manage"],
  needs: ["library.read", "queue", "people.names", "people.act"],
  connects: ["*"],
  apiPrefix: "/api/modules/mcp",
  uiSlots: [
    { slotId: "admin.tab", componentId: "connections", title: "Connected apps", order: 90 },
    { slotId: "account.settings", componentId: "mine", title: "Your connected apps", order: 90 },
    { slotId: "connect.screen", componentId: "connect", title: "Connect an app", order: 10 },
  ],
} as const satisfies ModuleManifest;
