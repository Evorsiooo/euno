/**
 * Object key rules shared by every `ObjectStorage` adapter, so a key that one
 * adapter accepts is never refused (or worse, treated differently) by another.
 */

/**
 * Validates an object key and returns it unchanged. Rejects empty keys,
 * absolute or backslash paths, control characters (including DEL), and empty,
 * `.` or `..` segments.
 */
export function sanitizeObjectKey(key: string): string {
  if (typeof key !== "string" || key.length === 0 || key.startsWith("/") || key.includes("\\")) {
    throw new Error("Invalid object key: must be a non-empty relative path");
  }
  for (let i = 0; i < key.length; i += 1) {
    const code = key.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      throw new Error("Invalid object key: control characters are forbidden");
    }
  }
  const segments = key.split("/");
  if (segments.some((seg) => seg.length === 0 || seg === "." || seg === "..")) {
    throw new Error("Invalid object key: empty or traversal segments are forbidden");
  }
  return key;
}
