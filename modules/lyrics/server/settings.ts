import { defineGroup, flag, int, rate } from "../../../platform/settings/fields";

/** Every number the admin may change. The values here are only where a new install starts. */
export const lyricsSettings = defineGroup("module-lyrics", "admin", {
  /** Look songs without an uploaded file up on lrclib.net. The song's title, artist, album and length are sent. */
  useLrclib: flag(true),
  /** Seconds to wait for lrclib.net. */
  lookupTimeoutSeconds: int(5, 1, 20),
  /** Days before a song with no words found is looked up again. */
  retryMissingDays: int(30, 1, 365),
  /** Minutes before looking again after lrclib.net could not be reached. */
  retryFailedMinutes: int(30, 1, 1_440),
  /** Largest lyrics file, in characters. Larger than about 60,000 also needs a larger request size under Advanced. */
  maxCharacters: int(50_000, 1_000, 500_000),
  /** Seconds a browser or cache may keep the words of a track. */
  cacheSeconds: int(300, 0, 3_600),
  staff: rate(120, 60),
});
