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
  /** Looks with nothing new before the pause becomes the quiet one. */
  quietAfterLooks: int(6, 1, 100),
  /** After a failed look the pause doubles each time, up to this many seconds. */
  retryMaxSeconds: int(300, 10, 3_600),
  /** How much chance moves that pause, so screens do not all come back at once. */
  retrySpreadPercent: int(25, 0, 50),
  /** Most muted people listed for the admin, latest first. */
  listedMuted: int(200, 10, 1_000),
  /** Seconds one answer is shared between listeners. */
  cacheSeconds: int(5, 0, 60),
  send: rate(5, 60),
  staff: rate(60, 60),
});
