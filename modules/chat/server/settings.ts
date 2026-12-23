import { defineGroup, int, rate } from "../../../platform/settings/fields";

/** Every number the admin may change. The values here are only where a new install starts. */
export const chatSettings = defineGroup("module-chat", "admin", {
  nameMaxLength: int(30, 3, 60),
  messageMaxLength: int(300, 20, 1_000),
  /** Messages shown, newest ones. */
  shownMessages: int(50, 10, 200),
  /** Messages older than this are no longer shown, and are removed when the next one arrives. */
  keepHours: int(24, 1, 720),
  /** How long a mute lasts. */
  muteDays: int(30, 1, 730),
  /** Seconds between two looks for new messages while people are talking. More requests the lower it is. */
  pollSeconds: int(10, 3, 120),
  /** The same when nothing new has arrived for a while. */
  quietPollSeconds: int(60, 10, 600),
  /** Seconds one answer is shared between listeners. */
  cacheSeconds: int(5, 0, 60),
  send: rate(5, 60),
  staff: rate(60, 60),
});
