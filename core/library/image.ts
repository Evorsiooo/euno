/**
 * Pictures the station stores (show artwork, the station logo, track covers): png, jpeg and webp. As with audio, the type
 * of a file is judged from its first bytes, never from its name or what the browser claims. SVG is not accepted: it can
 * carry scripts.
 */
export type ImageKind = "png" | "jpeg" | "webp";

export const IMAGE_CONTENT_TYPES: Readonly<Record<ImageKind, string>> = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

/** How many leading bytes `imageKindOf` needs. */
export const IMAGE_HEAD_BYTES = 12;

export function imageKindOfContentType(contentType: string): ImageKind | null {
  return (Object.keys(IMAGE_CONTENT_TYPES) as ImageKind[]).find((kind) => IMAGE_CONTENT_TYPES[kind] === contentType) ?? null;
}

const starts = (head: Uint8Array, offset: number, bytes: readonly number[]): boolean => bytes.every((byte, i) => head[offset + i] === byte);

/** The kind of picture the leading bytes show, or null. */
export function imageKindOf(head: Uint8Array): ImageKind | null {
  if (starts(head, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (starts(head, 0, [0xff, 0xd8, 0xff])) return "jpeg";
  // "RIFF", four size bytes, "WEBP".
  return starts(head, 0, [0x52, 0x49, 0x46, 0x46]) && starts(head, 8, [0x57, 0x45, 0x42, 0x50]) ? "webp" : null;
}

/** The object key of a stored picture: by content hash, so the same bytes are stored once. */
export function imageObjectKey(hash: string, kind: ImageKind): string {
  return `images/${hash.slice(0, 2)}/${hash}.${kind}`;
}

/** The hash back out of a key made by `imageObjectKey`, or null. */
export function hashOfImageKey(key: string): string | null {
  const match = /^images\/[0-9a-f]{2}\/([0-9a-f]{64})\.(?:png|jpeg|webp)$/.exec(key);
  return match?.[1] ?? null;
}

/** The station has one logo, kept under this owner id. */
export const STATION_LOGO_OWNER = "station";
/** The logo's four forms: square or wide, each with an optional one for dark mode. Keyed by the name of its address. */
export const STATION_LOGO_OWNERS = {
  logoUrl: STATION_LOGO_OWNER,
  logoDarkUrl: "station-dark",
  wideLogoUrl: "station-wide",
  wideLogoDarkUrl: "station-wide-dark",
} as const;
