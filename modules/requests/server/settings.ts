import { defineGroup, flag, int, rate } from "../../../platform/settings/fields";

/** Every number the admin may change. The values here are only where a new install starts. */
export const requestsSettings = defineGroup("module-requests", "admin", {
  /** When nobody is live, a request goes straight into the music. Off: it waits for a DJ. */
  playWithoutDj: flag(true),
  /** How long one visitor waits between two requests. */
  visitorWaitMinutes: int(30, 0, 10_080),
  /** How long the station waits between any two requests. */
  betweenRequestsMinutes: int(2, 0, 1_440),
  /** A song heard this recently cannot be asked for. */
  sameSongMinutes: int(120, 0, 10_080),
  /** Nor can an artist heard this recently. */
  sameArtistMinutes: int(30, 0, 1_440),
  maxWaiting: int(20, 1, 200),
  /** A request nobody played is dropped after this. */
  waitingHours: int(6, 1, 168),
  songsPerPage: int(20, 5, 100),
  studioCheckSeconds: int(30, 5, 600),
  request: rate(10, 600),
  search: rate(60, 60),
  staff: rate(120, 60),
});
