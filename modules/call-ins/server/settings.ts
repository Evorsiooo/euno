import { defineGroup, int, rate } from "../../../platform/settings/fields";

/** Every number the admin may change. The values here are only where a new install starts. */
export const callInsSettings = defineGroup("module-call-ins", "admin", {
  nameMaxLength: int(30, 3, 60),
  /** Most callers waiting at once. */
  maxWaiting: int(10, 1, 50),
  /** Most callers on air at once. */
  maxOnAir: int(2, 1, 8),
  /** Longest call, from going on air. */
  callMaxMinutes: int(10, 1, 60),
  /** A caller whose browser has not asked for this long is taken to have left. */
  goneSeconds: int(20, 10, 300),
  /** How often a waiting or speaking caller's browser asks how things stand. */
  callerPollSeconds: int(3, 2, 30),
  /** How often the Studio looks at who is waiting. */
  deskPollSeconds: int(5, 2, 60),
  /** How often Home looks whether the show is taking calls. */
  openPollSeconds: int(30, 10, 600),
  /** A caller's way into the voice room is replaced this long before it runs out. */
  renewBeforeSeconds: int(30, 5, 300),
  /** Seconds that answer is shared between listeners. */
  cacheSeconds: int(10, 0, 60),
  ask: rate(5, 600),
  /** Per address: several callers can share one. */
  caller: rate(300, 60),
  desk: rate(60, 60),
});
