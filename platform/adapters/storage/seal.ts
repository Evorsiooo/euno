/**
 * Keeps a storage's secret key unreadable in the database: AES-GCM with a key made from the station's session
 * secret. A copy of the database alone does not give the key away when the owner set `SESSION_SECRET` themselves;
 * when the app made that secret, it is in the same database. A changed session secret means the keys must be typed again.
 */
const INFO = "euno storage key v1";

async function keyFrom(secret: string): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const base = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: encoder.encode(INFO) }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const fromBase64 = (value: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

export async function seal(secret: string, value: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyFrom(secret), new TextEncoder().encode(value));
  return `${toBase64(iv)}.${toBase64(new Uint8Array(sealed))}`;
}

/** `null` when the value was not sealed with this secret. */
export async function unseal(secret: string, sealed: string): Promise<string | null> {
  const [iv, body] = sealed.split(".");
  if (iv === undefined || body === undefined) return null;
  try {
    const opened = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv) }, await keyFrom(secret), fromBase64(body));
    return new TextDecoder().decode(opened);
  } catch {
    return null;
  }
}
