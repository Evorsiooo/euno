import { defineGroup, int, rate, text } from "../../../platform/settings/fields";

/** Every number the admin may change. The values here are only where a new install starts. */
export const mcpSettings = defineGroup("module-mcp", "admin", {
  /** The station's own address, such as https://radio.example.com. Only needed when AI apps cannot connect. */
  publicUrl: text("", 0, 200),
  /** Minutes an app may work before it has to renew. */
  accessMinutes: int(60, 1, 1_440),
  /** An app that has not renewed for this many days is disconnected. */
  refreshDays: int(30, 1, 365),
  /** Seconds between pressing Allow and the app connecting. */
  codeSeconds: int(60, 10, 600),
  /** Minutes a link to add a picture works. */
  pictureLinkMinutes: int(15, 1, 120),
  maxConnections: int(10, 1, 200),
  /** Apps remembered that have asked to connect. The oldest unused one is forgotten first. */
  maxRegistered: int(100, 1, 1_000),
  /** Seconds to wait when reading an app's description from its own address. */
  fetchSeconds: int(5, 1, 15),
  /** Largest app description read, in bytes. */
  fetchMaxBytes: int(20_000, 1_000, 100_000),
  calls: rate(120, 60),
  signIn: rate(30, 60),
  register: rate(10, 3_600),
  staff: rate(60, 60),
});

export type McpRules = typeof mcpSettings.defaults;
