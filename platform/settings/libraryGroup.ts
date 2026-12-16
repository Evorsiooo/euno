import { defineGroup, int } from "./fields";

/**
 * The Library (ux-spec 5.2): page size of the track table, the longest tag text, and how many tracks one bulk change may
 * touch. UNVALIDATED starting values. The bulk limit stays under 90 because one query may carry 100 values on the smallest
 * supported database.
 */
export const LIBRARY_GROUP = defineGroup("library", "admin", {
  listPageSize: int(50, 1, 500),
  maxTagLength: int(200, 20, 1_000),
  maxBulkTracks: int(50, 1, 90),
  searchMaxLength: int(100, 10, 500),
});
