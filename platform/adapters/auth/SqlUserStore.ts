import {
  channelScopeToWire,
  isUserRole,
  parseChannelScope,
  type Database,
  type NewUser,
  type UserRecord,
  type SqlParam,
  type UserListQuery,
  type UserRole,
  type UserStore,
} from "../../contracts";

interface UserRow extends Record<string, unknown> {
  readonly id: string;
  readonly username: string;
  readonly password_hash: string;
  readonly role: string;
  readonly channels_json: string;
  readonly created_at_utc_ms: number;
  readonly updated_at_utc_ms: number;
}

const COLUMNS = "id, username, password_hash, role, channels_json, created_at_utc_ms, updated_at_utc_ms";

function parseChannels(json: string): ReturnType<typeof parseChannelScope> {
  try {
    return parseChannelScope(JSON.parse(json));
  } catch {
    return null;
  }
}

/** A row that does not parse is treated as no account: it can never sign in or gain access. */
function toRecord(row: UserRow): UserRecord | null {
  const channels = parseChannels(row.channels_json);
  if (!isUserRole(row.role) || channels === null) {
    return null;
  }
  return {
    id: row.id,
    username: row.username,
    passwordHash: row.password_hash,
    role: row.role,
    channels,
    createdAtUtcMs: row.created_at_utc_ms,
    updatedAtUtcMs: row.updated_at_utc_ms,
  };
}

/** Station accounts in the app's own database (`users` table, ADR 0004). */
export class SqlUserStore implements UserStore {
  constructor(
    private readonly db: Database,
    private readonly nowFn: () => number = Date.now,
  ) {}

  async findById(id: string): Promise<UserRecord | null> {
    const result = await this.db.query<UserRow>(`SELECT ${COLUMNS} FROM users WHERE id = ?`, [id]);
    const row = result.rows[0];
    return row === undefined ? null : toRecord(row);
  }

  async findByUsername(username: string): Promise<UserRecord | null> {
    const result = await this.db.query<UserRow>(`SELECT ${COLUMNS} FROM users WHERE username = ?`, [username]);
    const row = result.rows[0];
    return row === undefined ? null : toRecord(row);
  }

  async create(user: NewUser): Promise<"created" | "username_taken"> {
    const now = Math.trunc(this.nowFn());
    const result = await this.db.execute(
      `INSERT INTO users (id, username, password_hash, role, channels_json, created_at_utc_ms, updated_at_utc_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(username) DO NOTHING`,
      [user.id, user.username, user.passwordHash, user.role, JSON.stringify(channelScopeToWire(user.channels)), now, now],
    );
    return result.rowsWritten === 0 ? "username_taken" : "created";
  }

  async createFirstAdmin(user: NewUser): Promise<"created" | "admin_exists" | "username_taken"> {
    const now = Math.trunc(this.nowFn());
    if (user.role !== "admin") {
      throw new Error("createFirstAdmin needs an admin account");
    }
    // One statement: the admin check and the insert cannot be separated by another request.
    const result = await this.db.execute(
      `INSERT INTO users (id, username, password_hash, role, channels_json, created_at_utc_ms, updated_at_utc_ms)
       SELECT ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin')
       ON CONFLICT(username) DO NOTHING`,
      [user.id, user.username, user.passwordHash, user.role, JSON.stringify(channelScopeToWire(user.channels)), now, now],
    );
    if (result.rowsWritten > 0) {
      return "created";
    }
    return (await this.hasAdmin()) ? "admin_exists" : "username_taken";
  }

  async hasAdmin(): Promise<boolean> {
    const result = await this.db.query<{ readonly present: number }>(
      "SELECT 1 AS present FROM users WHERE role = 'admin' LIMIT 1",
    );
    return result.rows.length > 0;
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<boolean> {
    const result = await this.db.execute("UPDATE users SET password_hash = ?, updated_at_utc_ms = ? WHERE id = ?", [
      passwordHash,
      Math.trunc(this.nowFn()),
      id,
    ]);
    return result.rowsWritten > 0;
  }

  async updateUsername(id: string, username: string): Promise<"changed" | "username_taken" | "not_found"> {
    // One statement, so two people cannot take the same name at once.
    const result = await this.db.execute(
      "UPDATE users SET username = ?, updated_at_utc_ms = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM users WHERE username = ? AND id != ?)",
      [username, Math.trunc(this.nowFn()), id, username, id],
    );
    if (result.rowsWritten > 0) return "changed";
    return (await this.findById(id)) === null ? "not_found" : "username_taken";
  }

  async list(query: UserListQuery): Promise<readonly UserRecord[]> {
    const where: string[] = [];
    const params: SqlParam[] = [];
    if (query.role !== undefined) {
      where.push("role = ?");
      params.push(query.role);
    }
    if (query.afterUsername !== undefined) {
      where.push("username > ?");
      params.push(query.afterUsername);
    }
    const clause = where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`;
    const result = await this.db.query<UserRow>(
      `SELECT ${COLUMNS} FROM users ${clause} ORDER BY username LIMIT ?`,
      [...params, Math.trunc(query.limit)],
    );
    return result.rows.flatMap((row) => {
      const record = toRecord(row);
      return record === null ? [] : [record];
    });
  }

  async changeRole(id: string, role: UserRole): Promise<"changed" | "last_admin" | "not_found"> {
    // One statement: the "another admin exists" check and the update cannot be separated by another request.
    const result = await this.db.execute(
      `UPDATE users SET role = ?, updated_at_utc_ms = ?
       WHERE id = ? AND (role != 'admin' OR ? = 'admin' OR (SELECT COUNT(*) FROM users WHERE role = 'admin') > 1)`,
      [role, Math.trunc(this.nowFn()), id, role],
    );
    if (result.rowsWritten > 0) {
      return "changed";
    }
    return (await this.findById(id)) === null ? "not_found" : "last_admin";
  }

  async deleteById(id: string): Promise<"deleted" | "last_admin" | "not_found"> {
    const result = await this.db.execute(
      "DELETE FROM users WHERE id = ? AND (role != 'admin' OR (SELECT COUNT(*) FROM users WHERE role = 'admin') > 1)",
      [id],
    );
    if (result.rowsWritten > 0) {
      // The profile picture goes with the account; the file itself is removed by the unused-picture clean-up.
      await this.db.execute("DELETE FROM image_refs WHERE owner_kind = 'avatar' AND owner_id = ?", [id]);
      return "deleted";
    }
    return (await this.findById(id)) === null ? "not_found" : "last_admin";
  }
}
