import { defineGroup, int } from "./fields";

/**
 * Playlists (ux-spec 5.3): how many there may be, how long a name may be, the biggest X of the two "once per X" modes,
 * the biggest weight, how many tracks one change may carry (under 90: one query may carry 100 values on the smallest
 * supported database) and how many a playlist may hold. UNVALIDATED starting values; the admin replaces them.
 */
export const PLAYLISTS_GROUP = defineGroup("playlists", "admin", {
  maxPlaylists: int(200, 1, 2_000),
  maxNameLength: int(100, 10, 500),
  maxOncePerSongs: int(100, 2, 10_000),
  maxOncePerMinutes: int(1_440, 1, 100_000),
  maxWeight: int(100, 1, 10_000),
  maxTracksPerChange: int(50, 1, 90),
  maxTracksPerPlaylist: int(5_000, 1, 100_000),
  trackPageSize: int(50, 1, 500),
  maxPlayWindows: int(10, 1, 100),
});

/**
 * Repeat avoidance (ux-spec 6.8): how long, in minutes, a track, an artist and an album must rest before they may play
 * again. UNVALIDATED starting values; 0 switches a window off. Phase 5 compliance adds legal minimums on top of these.
 */
export const ROTATION_GROUP = defineGroup("rotation", "admin", {
  trackSeparationMinutes: int(240, 0, 10_080),
  artistSeparationMinutes: int(60, 0, 10_080),
  albumSeparationMinutes: int(120, 0, 10_080),
});
