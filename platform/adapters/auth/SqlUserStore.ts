import {
  channelScopeToWire,
  isUserRole,
  parseChannelScope,
  type Database,
  type NewUser,
  type UserRecord,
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
}
