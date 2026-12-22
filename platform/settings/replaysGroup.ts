import { defineGroup, flag, int } from "./fields";

/**
 * Replays of live shows: whether shows are noted, how many tracks one keeps, and the size of one page and of the words
 * a DJ writes, and how the DJ's voice is recorded and uploaded. UNVALIDATED starting values.
 */
export const REPLAYS_GROUP = defineGroup("replays", "admin", {
  recordShows: flag(true),
  /** Off: no replay can be jumped through, whatever its own switch says. */
  allowJumping: flag(true),
  maxTracks: int(500, 1, 2_000),
  /** A replay copies the desk up to this many commands into the show (fader moves count). `0`: desk shows are not copied. */
  maxDeskEvents: int(5_000, 0, 20_000),
  listPageSize: int(20, 1, 200),
  maxTitleLength: int(120, 1, 500),
  maxDescriptionLength: int(2_000, 0, 10_000),
  recordVoice: flag(true),
  voiceSegmentSeconds: int(60, 10, 600),
  voiceBitsPerSecond: int(64_000, 16_000, 256_000),
  maxVoiceSegmentBytes: int(3_000_000, 100_000, 20_000_000),
  maxVoiceSegments: int(480, 1, 5_000),
  voiceUploadLinkSeconds: int(300, 30, 3_600),
  voiceLateSeconds: int(600, 0, 86_400),
  voiceDeletesPerRequest: int(25, 1, 500),
});
