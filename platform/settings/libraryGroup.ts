import { defineGroup, flag, int, text } from "./fields";

/**
 * The Library (ux-spec 5.2): page size of the track table, the longest tag text, how many tracks one bulk change may
 * touch, and the upload limits. UNVALIDATED starting values. The bulk limit stays under 90 because one query may carry 100 values on the smallest
 * supported database.
 */
export const LIBRARY_GROUP = defineGroup("library", "admin", {
  listPageSize: int(50, 1, 500),
  maxTagLength: int(200, 20, 1_000),
  maxBulkTracks: int(50, 1, 90),
  searchMaxLength: int(100, 10, 500),
  /** Playlist files (`.m3u`, `.m3u8`, `.pls`) added in Add tracks: the biggest file and the most entries one may bring in. */
  maxImportFileBytes: int(1_000_000, 1_000, 50_000_000),
  maxImportEntries: int(2_000, 1, 100_000),
  /** Largest audio file one upload may carry, in bytes (seed 100 MB: a long mp3 or m4a). */
  maxUploadBytes: int(100_000_000, 1_000, Number.MAX_SAFE_INTEGER),
  /** How long an upload link works, in seconds. */
  uploadLinkSeconds: int(900, 60, 604_800),
  /**
   * Files one start or finish request may carry (under 90 for the same reason as the bulk limit). Seed 5: a finish asks the
   * storage and database several times per file, and Cloudflare's free plan allows 50 outside requests per request. Raise
   * it where both are the host's own.
   */
  maxFilesPerRequest: int(5, 1, 90),
  /** Longest track, in milliseconds (seed 4 hours). */
  maxTrackMs: int(14_400_000, 1_000, 86_400_000),
  /** Longest one start or finish request may take before the file is shown as failed, in seconds. */
  uploadRequestSeconds: int(60, 5, 3_600),
  /** How long the bytes of one file may go without any progress before the upload is given up, in seconds. */
  uploadStallSeconds: int(60, 5, 3_600),
  /** Database rows one finished upload is counted as when the usage limits are checked (the reservation, the stored object, the track and the clean-up). */
  rowsPerUpload: int(4, 1, 100),
  /** Requests one upload start and finish are counted as when the usage limits are checked. */
  requestsPerUpload: int(2, 1, 100),
  /**
   * Fill a missing album from MusicBrainz when a track is added. Off until turned on: it sends the title and artist to
   * that service, needs a contact address (its rule), and is free for non-commercial stations only.
   */
  catalogLookup: flag(false),
  catalogContact: text("", 0, 200),
  /** How sure the catalog's match must be, out of 100. */
  catalogMinScore: int(95, 50, 100),
  catalogTimeoutSeconds: int(5, 1, 60),
});
