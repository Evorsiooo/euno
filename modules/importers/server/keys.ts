import { sha256Hex, type Database } from "../../../platform/contracts";

/**
 * Access keys of the upload service. Only the SHA-256 of a key is stored: a key is 32 random bytes,
 * so there is nothing to guess and no slow hashing is needed.
 */

export const MIGRATIONS = [
  {
    tag: "importers/0001_keys",
    sql: "CREATE TABLE importers_keys (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL, local_account INTEGER NOT NULL, created_at_utc_ms INTEGER NOT NULL, last_used_at_utc_ms INTEGER)",
  },
] as const;

export interface KeyRow {
  readonly id: string;
  readonly name: string;
  readonly createdAtUtcMs: number;
  readonly lastUsedAtUtcMs: number | null;
}

export async function listKeys(database: Database): Promise<readonly KeyRow[]> {
  const { rows } = await database.query<{ id: string; name: string; created_at_utc_ms: number; last_used_at_utc_ms: number | null }>(
    "SELECT id, name, created_at_utc_ms, last_used_at_utc_ms FROM importers_keys ORDER BY created_at_utc_ms, id",
  );
  return rows.map((row) => ({ id: row.id, name: row.name, createdAtUtcMs: row.created_at_utc_ms, lastUsedAtUtcMs: row.last_used_at_utc_ms }));
}

function newSecret(): string {
  return `key_${Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** Makes a key and returns it: the only time it can be read. Null when the station already has `most`. */
export async function createKey(database: Database, key: { readonly name: string; readonly userId: string; readonly localAccount: boolean }, most: number, nowUtcMs: number): Promise<string | null> {
  const secret = newSecret();
  // One conditional statement, so two admins at once cannot pass the limit.
  const { rowsWritten } = await database.execute(
    "INSERT INTO importers_keys (id, name, key_hash, user_id, local_account, created_at_utc_ms) SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM importers_keys) < ?",
    [crypto.randomUUID(), key.name, await sha256Hex(secret), key.userId, key.localAccount ? 1 : 0, nowUtcMs, most],
  );
  return rowsWritten > 0 ? secret : null;
}

export async function deleteKey(database: Database, id: string): Promise<void> {
  await database.execute("DELETE FROM importers_keys WHERE id = ?", [id]);
}

export interface KeyOwner {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  /** Made by an account stored here, which must still be an administrator for the key to work. */
  readonly localAccount: boolean;
  readonly lastUsedAtUtcMs: number | null;
}

/** Whose key a request carries (`Authorization: Bearer key_...`), or null. */
export async function ownerOf(database: Database, request: Request): Promise<KeyOwner | null> {
  const secret = /^Bearer (key_[0-9a-f]{64})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (secret === undefined) return null;
  const { rows } = await database.query<{ id: string; user_id: string; name: string; local_account: number; last_used_at_utc_ms: number | null }>(
    "SELECT id, user_id, name, local_account, last_used_at_utc_ms FROM importers_keys WHERE key_hash = ?",
    [await sha256Hex(secret)],
  );
  const [row] = rows;
  return row === undefined ? null : { id: row.id, userId: row.user_id, name: row.name, localAccount: row.local_account === 1, lastUsedAtUtcMs: row.last_used_at_utc_ms };
}

export async function markUsed(database: Database, id: string, nowUtcMs: number): Promise<void> {
  await database.execute("UPDATE importers_keys SET last_used_at_utc_ms = ? WHERE id = ?", [nowUtcMs, id]);
}
