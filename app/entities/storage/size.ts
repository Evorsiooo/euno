/** Storage providers count in thousands, so 1 GB is 1,000,000,000 bytes. */
const GB = 1_000_000_000;

export function sizeText(bytes: number): string {
  if (bytes < 1_000_000) return `${Math.ceil(bytes / 1_000)} KB`;
  if (bytes < GB) return `${Math.round(bytes / 1_000_000)} MB`;
  return `${new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(bytes / GB)} GB`;
}

export const gbText = (bytes: number): string => String(bytes / GB);

/** Bytes for a number of GB typed by the admin, or null when it is not a number from 0. */
export function bytesFromGb(text: string): number | null {
  if (text.trim() === "") return null;
  const bytes = Math.round(Number(text) * GB);
  return Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null;
}
