import type { UserRole } from "../../contracts";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/** Encodes raw bytes into unpadded URL-safe Base64 (RFC 4648 §5). */
export function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * Decodes an unpadded or padded Base64URL string into bytes.
 * Returns `null` when the input contains invalid Base64 characters.
 */
export function decodeBase64Url(input: string): Uint8Array | null {
  if (input.length === 0 || /[^A-Za-z0-9\-_=]/.test(input)) {
    return null;
  }
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const paddingLength = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(paddingLength);
  try {
    const binary = atob(padded);
    const output = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      output[i] = binary.charCodeAt(i);
    }
    return output;
  } catch (err) {
    void err;
    return null;
  }
}

/** Encodes a UTF-8 string into Base64URL. */
export function encodeStringBase64Url(value: string): string {
  return encodeBase64Url(textEncoder.encode(value));
}

/** Decodes a Base64URL-encoded UTF-8 JSON object; returns `null` on failure. */
export function decodeJsonBase64Url(segment: string): Record<string, unknown> | null {
  const bytes = decodeBase64Url(segment);
  if (bytes === null) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(textDecoder.decode(bytes));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    void err;
    return null;
  }
}

/** Constant-time byte slice equality check avoiding early exits. */
export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  const maxLength = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLength; i += 1) {
    const byteA = i < a.length ? (a[i] ?? 0) : 0;
    const byteB = i < b.length ? (b[i] ?? 0) : 0;
    diff |= byteA ^ byteB;
  }
  return diff === 0;
}

/** Imports an HMAC-SHA256 secret key for WebCrypto sign and verify operations. */
export async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

/** Computes an HMAC-SHA256 signature over `message` and encodes it as Base64URL. */
export async function signHmacBase64Url(key: CryptoKey, message: string): Promise<string> {
  const signature = await crypto.subtle.sign("HMAC", key, textEncoder.encode(message));
  return encodeBase64Url(new Uint8Array(signature));
}

/** Verifies a Base64URL HMAC-SHA256 signature over `message` in constant time. */
export async function verifyHmacBase64Url(
  key: CryptoKey,
  message: string,
  signatureB64: string,
): Promise<boolean> {
  const signatureBytes = decodeBase64Url(signatureB64);
  if (signatureBytes === null || signatureBytes.length === 0) {
    return false;
  }
  const sigCopy = new Uint8Array(signatureBytes);
  return crypto.subtle.verify("HMAC", key, sigCopy, textEncoder.encode(message));
}

/** Derives PBKDF2-SHA256 key bytes from `password` and `salt`. */
export async function derivePbkdf2Bits(
  password: string,
  salt: Uint8Array,
  iterations: number,
  byteLength: number,
): Promise<Uint8Array> {
  const baseKey = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const saltCopy = new Uint8Array(salt);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltCopy,
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    byteLength * 8,
  );
  return new Uint8Array(bits);
}

/** Validates whether an untrusted value is a valid `UserRole`. */
export function isUserRole(value: unknown): value is UserRole {
  return value === "admin" || value === "dj" || value === "listener";
}

/** Extracts a validated array of non-empty channel ID strings, or `null` on invalid input. */
export function parseChannelIdList(value: unknown): readonly string[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || item.length === 0) {
      return null;
    }
    result.push(item);
  }
  return result;
}
