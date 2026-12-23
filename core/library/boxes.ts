/** Small readers for the two containers the Library stores: MP4 boxes and the ID3v2 header. Pure. */

export interface Span {
  readonly start: number;
  readonly end: number;
}

export interface Box extends Span {
  readonly name: string;
  /** Where the box itself starts, before its size and name. */
  readonly at: number;
}

export const u32 = (b: Uint8Array, at: number): number => (((b[at] ?? 0) << 24) | ((b[at + 1] ?? 0) << 16) | ((b[at + 2] ?? 0) << 8) | (b[at + 3] ?? 0)) >>> 0;

export const idText = (b: Uint8Array, at: number): string => String.fromCharCode(...b.subarray(at, at + 4));

/** The boxes inside a span. Stops at the first one that does not fit. `meta` contents start after its four flag bytes. */
export function* boxesIn(bytes: Uint8Array, span: Span): Generator<Box> {
  let at = span.start;
  while (at + 8 <= span.end) {
    const size = u32(bytes, at);
    if (size < 8 || at + size > span.end) return;
    yield { name: idText(bytes, at + 4), at, start: at + 8, end: at + size };
    at += size;
  }
}

export function findBox(bytes: Uint8Array, span: Span, name: string): Box | null {
  for (const box of boxesIn(bytes, span)) if (box.name === name) return box;
  return null;
}

/** The whole length of an ID3v2 tag at the start, header and footer included; 0 when there is none. */
export function id3Length(bytes: Uint8Array): number {
  if (bytes.length < 10 || idText(bytes, 0).slice(0, 3) !== "ID3") return 0;
  const size = [6, 7, 8, 9].reduce((sum, at) => (sum << 7) | ((bytes[at] ?? 0) & 0x7f), 0);
  const footer = ((bytes[5] ?? 0) & 0x10) !== 0 ? 10 : 0;
  return 10 + size + footer;
}
