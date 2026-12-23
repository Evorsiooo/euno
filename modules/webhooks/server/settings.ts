import { defineGroup, int, rate, text } from "../../../platform/settings/fields";

/** Every number the admin may change. The values here are only where a new install starts. */
export const webhooksSettings = defineGroup("module-webhooks", "admin", {
  /** Seconds between two looks for something new. There is no timer: a look happens when the station is in use. */
  checkSeconds: int(30, 5, 3_600),
  /** A "Now playing" message still unsent after this many seconds is dropped. */
  staleSeconds: int(300, 30, 3_600),
  /** Listener counts that send a message, each once a day. Needs the Listener figures module. */
  milestones: text("10, 25, 50, 100, 250, 500, 1000", 1, 200),
  /** How many times one message is tried before it is given up. */
  maxAttempts: int(4, 1, 10),
  /** Seconds before the second try. Each later wait is twice as long, with some chance added. */
  retrySeconds: int(60, 5, 3_600),
  /** Seconds to wait for an address to answer. */
  timeoutSeconds: int(5, 1, 20),
  /** Messages sent in one look, at most. */
  sendsPerCheck: int(4, 1, 10),
  /** The longest wait between two tries of one message, in minutes. */
  maxRetryWaitMinutes: int(360, 5, 1_440),
  /** New songs announced in one look. A large upload is announced over several. */
  newSongsPerCheck: int(3, 1, 10),
  maxAddresses: int(5, 1, 20),
  staff: rate(60, 60),
  test: rate(10, 60),
});

export type WebhookRules = typeof webhooksSettings.defaults;
