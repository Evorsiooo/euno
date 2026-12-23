import { defineGroup, int } from "./fields";

/**
 * Pictures (show artwork, station logo, track covers). Public: the browser shrinks and compresses a picture before it
 * uploads it, so it needs these. UNVALIDATED starting values.
 */
export const IMAGES_GROUP = defineGroup("images", "public", {
  /** Largest picture file one upload may carry, in bytes. */
  maxUploadBytes: int(1_000_000, 10_000, 20_000_000),
  /** The longer side a picture is shrunk to before upload, in pixels. */
  maxDimensionPx: int(1_024, 64, 8_192),
  /** Compression quality for webp and jpeg. */
  qualityPercent: int(85, 1, 100),
  /** How long an upload link works, in seconds. */
  uploadLinkSeconds: int(900, 60, 604_800),
  /** How long the browser waits for one picture to reach storage, in seconds. */
  uploadTimeoutSeconds: int(120, 10, 900),
});
