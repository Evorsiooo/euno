import type { Permission } from "../../../platform/contracts";
import type { Database } from "../../../platform/contracts";
import type { ModuleMigration } from "../../serverTypes";

export const mcpMigrations: readonly ModuleMigration[] = [
  {
    tag: "mcp/0001_create",
    sql: [
      "CREATE TABLE mcp_clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, redirect_uris TEXT NOT NULL, created_at INTEGER NOT NULL)",
      "CREATE TABLE mcp_codes (code_hash TEXT PRIMARY KEY, purpose TEXT NOT NULL, user_id TEXT NOT NULL, data TEXT NOT NULL, expires_at INTEGER NOT NULL)",
      "CREATE TABLE mcp_grants (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, client_id TEXT NOT NULL, client_name TEXT NOT NULL, scopes TEXT NOT NULL, password_stamp TEXT NOT NULL, " +
        "access_hash TEXT NOT NULL, access_expires_at INTEGER NOT NULL, refresh_hash TEXT NOT NULL, old_refresh_hash TEXT, refresh_expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL)",
      "CREATE UNIQUE INDEX mcp_grants_access ON mcp_grants (access_hash)",
      "CREATE UNIQUE INDEX mcp_grants_refresh ON mcp_grants (refresh_hash)",
    ].join("--> statement-breakpoint\n"),
  },
];

export interface Client {
  readonly id: string;
  readonly name: string;
  readonly redirectUris: readonly string[];
}

/** Forgets the oldest apps that nobody connected, so asking to be remembered cannot fill the database. */
export async function addClient(database: Database, client: Client, max: number, now: number): Promise<void> {
  await database.batch([
    { sql: "INSERT INTO mcp_clients (id, name, redirect_uris, created_at) VALUES (?, ?, ?, ?)", params: [client.id, client.name, JSON.stringify(client.redirectUris), now] },
    {
      sql: "DELETE FROM mcp_clients WHERE id NOT IN (SELECT client_id FROM mcp_grants) AND id NOT IN (SELECT id FROM mcp_clients ORDER BY created_at DESC, id LIMIT ?)",
      params: [max],
    },
  ]);
}

export async function findClient(database: Database, id: string): Promise<Client | null> {
  const { rows } = await database.query<{ name: string; redirect_uris: string }>("SELECT name, redirect_uris FROM mcp_clients WHERE id = ?", [id]);
  const row = rows[0];
  return row === undefined ? null : { id, name: row.name, redirectUris: JSON.parse(row.redirect_uris) as string[] };
}

/** A one-time code. Only its hash is kept. Old ones are cleared as new ones come in. */
export async function addCode(database: Database, code: { hash: string; purpose: string; userId: string; data: unknown; expiresAt: number }, now: number): Promise<void> {
  await database.batch([
    { sql: "DELETE FROM mcp_codes WHERE expires_at <= ?", params: [now] },
    { sql: "INSERT INTO mcp_codes (code_hash, purpose, user_id, data, expires_at) VALUES (?, ?, ?, ?, ?)", params: [code.hash, code.purpose, code.userId, JSON.stringify(code.data), code.expiresAt] },
  ]);
}

export interface Code<T> {
  readonly userId: string;
  readonly data: T;
}

interface CodeRow extends Record<string, unknown> {
  readonly user_id: string;
  readonly data: string;
}

const toCode = <T>(row: CodeRow | undefined): Code<T> | null => (row === undefined ? null : { userId: row.user_id, data: JSON.parse(row.data) as T });

/** Takes the code: one statement, so it can be used once however many requests arrive together. */
export async function takeCode<T>(database: Database, hash: string, purpose: string, now: number): Promise<Code<T> | null> {
  const { rows } = await database.query<CodeRow>("DELETE FROM mcp_codes WHERE code_hash = ? AND purpose = ? AND expires_at > ? RETURNING user_id, data", [hash, purpose, now]);
  return toCode<T>(rows[0]);
}

export async function peekCode<T>(database: Database, hash: string, purpose: string, now: number): Promise<Code<T> | null> {
  const { rows } = await database.query<CodeRow>("SELECT user_id, data FROM mcp_codes WHERE code_hash = ? AND purpose = ? AND expires_at > ?", [hash, purpose, now]);
  return toCode<T>(rows[0]);
}

export interface Grant {
  readonly id: string;
  readonly userId: string;
  readonly clientId: string;
  readonly clientName: string;
  readonly scopes: readonly Permission[];
  /** The account's password as it was when the app was allowed (`ModuleContext.passwordStamp`). */
  readonly passwordStamp: string;
  readonly createdAtUtcMs: number;
}

interface GrantRow extends Record<string, unknown> {
  readonly id: string;
  readonly user_id: string;
  readonly client_id: string;
  readonly client_name: string;
  readonly scopes: string;
  readonly password_stamp: string;
  readonly created_at: number;
}

const COLUMNS = "id, user_id, client_id, client_name, scopes, password_stamp, created_at";
const toGrant = (row: GrantRow): Grant => ({
  id: row.id,
  userId: row.user_id,
  clientId: row.client_id,
  clientName: row.client_name,
  scopes: row.scopes.split(" ") as Permission[],
  passwordStamp: row.password_stamp,
  createdAtUtcMs: Number(row.created_at),
});

export interface TokenHashes {
  readonly access: string;
  readonly accessExpiresAt: number;
  readonly refresh: string;
  readonly refreshExpiresAt: number;
}

/** A new connection. Connections that ran out go, and past `max` the person's oldest ones go too. */
export async function addGrant(database: Database, grant: Grant, tokens: TokenHashes, max: number): Promise<void> {
  await database.batch([
    { sql: "DELETE FROM mcp_grants WHERE refresh_expires_at <= ?", params: [grant.createdAtUtcMs] },
    {
      sql: `INSERT INTO mcp_grants (${COLUMNS}, access_hash, access_expires_at, refresh_hash, refresh_expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [grant.id, grant.userId, grant.clientId, grant.clientName, grant.scopes.join(" "), grant.passwordStamp, grant.createdAtUtcMs, tokens.access, tokens.accessExpiresAt, tokens.refresh, tokens.refreshExpiresAt],
    },
    {
      sql: "DELETE FROM mcp_grants WHERE user_id = ? AND id NOT IN (SELECT id FROM mcp_grants WHERE user_id = ? ORDER BY created_at DESC, id LIMIT ?)",
      params: [grant.userId, grant.userId, max],
    },
  ]);
}

export async function grantByAccess(database: Database, hash: string, now: number): Promise<Grant | null> {
  const { rows } = await database.query<GrantRow>(`SELECT ${COLUMNS} FROM mcp_grants WHERE access_hash = ? AND access_expires_at > ?`, [hash, now]);
  return rows[0] === undefined ? null : toGrant(rows[0]);
}

/**
 * Swaps the renewal token for new tokens. A token that was already swapped means two parties hold it, so the
 * connection is dropped.
 */
export async function renewGrant(database: Database, clientId: string, old: string, tokens: TokenHashes, now: number): Promise<Grant | null> {
  const { rows } = await database.query<GrantRow>(
    `UPDATE mcp_grants SET access_hash = ?, access_expires_at = ?, refresh_hash = ?, old_refresh_hash = ?, refresh_expires_at = ?
     WHERE refresh_hash = ? AND client_id = ? AND refresh_expires_at > ? RETURNING ${COLUMNS}`,
    [tokens.access, tokens.accessExpiresAt, tokens.refresh, old, tokens.refreshExpiresAt, old, clientId, now],
  );
  if (rows[0] !== undefined) return toGrant(rows[0]);
  await database.execute("DELETE FROM mcp_grants WHERE old_refresh_hash = ? AND client_id = ?", [old, clientId]);
  return null;
}

export async function dropByToken(database: Database, hash: string): Promise<void> {
  await database.execute("DELETE FROM mcp_grants WHERE access_hash = ? OR refresh_hash = ?", [hash, hash]);
}

export async function grants(database: Database, now: number): Promise<readonly Grant[]> {
  const { rows } = await database.query<GrantRow>(`SELECT ${COLUMNS} FROM mcp_grants WHERE refresh_expires_at > ? ORDER BY created_at DESC, id LIMIT 500`, [now]);
  return rows.map(toGrant);
}

export async function dropGrant(database: Database, id: string): Promise<boolean> {
  return (await database.execute("DELETE FROM mcp_grants WHERE id = ?", [id])).rowsWritten > 0;
}
