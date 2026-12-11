import type { Database } from "../contracts";

/**
 * Secrets the app makes for itself (ADR 0004, decision 4): one random value per installation,
 * created on first use and kept in the app database (`app_settings`, key `secret.<name>`).
 * An environment value, when the owner sets one, always wins and is never stored.
 */

/** Shortest accepted secret, in characters. Same floor as the environment values. */
export const MIN_GENERATED_SECRET_LENGTH = 32;

export type GeneratedSecretName = "session" | "ipHash";

export class SecretStoreError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "SecretStoreError";
  }
}

function makeSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function readStored(db: Database, key: string): Promise<string | null> {
  const result = await db.query<{ value_json: string }>("SELECT value_json FROM app_settings WHERE key = ?", [key]);
  const row = result.rows[0];
  if (row === undefined) {
    return null;
  }
  let value: unknown;
  try {
    value = JSON.parse(row.value_json);
  } catch {
    throw new SecretStoreError(`Stored secret ${key} is not readable`);
  }
  if (typeof value !== "string" || value.length < MIN_GENERATED_SECRET_LENGTH) {
    throw new SecretStoreError(`Stored secret ${key} is not valid`);
  }
  return value;
}

/**
 * Returns the stored secret, creating it first if none exists. The write only fills an empty
 * slot, then everyone reads back, so instances that start together all end up with one value.
 */
export async function loadOrCreateSecret(
  db: Database,
  name: GeneratedSecretName,
  nowFn: () => number = Date.now,
): Promise<string> {
  const key = `secret.${name}`;
  const existing = await readStored(db, key);
  if (existing !== null) {
    return existing;
  }
  await db.execute(
    "INSERT INTO app_settings (key, value_json, updated_at_utc_ms) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING",
    [key, JSON.stringify(makeSecret()), nowFn()],
  );
  const stored = await readStored(db, key);
  if (stored === null) {
    throw new SecretStoreError(`Secret ${key} could not be saved`);
  }
  return stored;
}
