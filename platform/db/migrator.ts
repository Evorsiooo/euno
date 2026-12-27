import type { Database, SqlStatement } from "../contracts";

/**
 * Self-migrating schema (ADR 0003, decision 4). The app applies its own migrations through the
 * `Database` contract, so no host needs a manual migration command. The SQL files are the ones
 * `drizzle-kit` writes; `bundledMigrations.ts` carries them inside the app.
 */

/** One migration: its file name without `.sql`, and the whole file. */
export interface Migration {
  readonly tag: string;
  readonly sql: string;
}

/** A migration could not be applied. The message is for server logs only. */
export class MigrationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "MigrationError";
  }
}

const STATEMENT_BREAKPOINT = "--> statement-breakpoint";

function isCommentOnly(statement: string): boolean {
  return statement.split("\n").every((line) => line.trim() === "" || line.trim().startsWith("--"));
}

/** Splits one migration file into its statements, as `drizzle-kit` marks them. */
export function splitMigration(sql: string): string[] {
  return sql
    .split(STATEMENT_BREAKPOINT)
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !isCommentOnly(part));
}

export interface ApplyMigrationsOptions {
  readonly nowFn?: () => number;
  /** Receives plain notes for server logs. */
  readonly log?: (detail: string) => void;
}

interface TagRow extends Record<string, unknown> {
  readonly tag: string;
}

async function readAppliedTags(db: Database): Promise<Set<string>> {
  const result = await db.query<TagRow>("SELECT tag FROM schema_migrations");
  return new Set(result.rows.map((row) => row.tag));
}

/**
 * A database set up earlier with `wrangler d1 migrations apply` has the tables but no
 * `schema_migrations` rows. Its own record (`d1_migrations`, file names) tells which of our
 * migrations already ran, so the app does not try to create those tables again.
 */
async function adoptWranglerRecord(db: Database, known: ReadonlySet<string>, nowMs: number): Promise<void> {
  const exists = await db.query("SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'd1_migrations'");
  if (exists.rows.length === 0) {
    return;
  }
  const done = await db.query<{ name: string }>("SELECT name FROM d1_migrations");
  const statements: SqlStatement[] = [];
  for (const row of done.rows) {
    const tag = String(row.name).replace(/\.sql$/, "");
    if (known.has(tag)) {
      statements.push({
        sql: "INSERT OR IGNORE INTO schema_migrations (tag, applied_at_utc_ms) VALUES (?, ?)",
        params: [tag, nowMs],
      });
    }
  }
  for (let start = 0; start < statements.length; start += db.maxBatchSize) {
    await db.batch(statements.slice(start, start + db.maxBatchSize));
  }
}

/**
 * Applies every migration that has not run yet, oldest first. Each migration is one atomic
 * `batch()` that also records it, so a migration is never half applied. When several instances
 * start together, one wins; the others see the migration recorded and carry on.
 * Returns the tags this call applied.
 */
export async function applyMigrations(
  db: Database,
  migrations: readonly Migration[],
  options: ApplyMigrationsOptions = {},
): Promise<readonly string[]> {
  const now = options.nowFn ?? Date.now;
  const known = new Set(migrations.map((migration) => migration.tag));
  if (known.size !== migrations.length) {
    throw new MigrationError("Two migrations share a tag");
  }
  // Every start runs this, and each query is a trip to the database: the table is only made when reading it fails.
  let applied = await readAppliedTags(db).catch(async () => {
    await db.execute("CREATE TABLE IF NOT EXISTS schema_migrations (tag TEXT PRIMARY KEY NOT NULL, applied_at_utc_ms INTEGER NOT NULL)");
    return readAppliedTags(db);
  });
  if (applied.size === 0) {
    await adoptWranglerRecord(db, known, now());
    applied = await readAppliedTags(db);
  }
  const ran: string[] = [];
  for (const migration of migrations) {
    if (applied.has(migration.tag)) {
      continue;
    }
    const statements: SqlStatement[] = splitMigration(migration.sql).map((sql) => ({ sql, params: [] }));
    // The record is the last statement of the same batch, so the migration and its record stand or fall together.
    statements.push({
      sql: "INSERT INTO schema_migrations (tag, applied_at_utc_ms) VALUES (?, ?)",
      params: [migration.tag, now()],
    });
    if (statements.length > db.maxBatchSize) {
      throw new MigrationError(`Migration ${migration.tag} needs ${statements.length} statements in one batch but the database allows ${db.maxBatchSize}`);
    }
    try {
      await db.batch(statements);
      ran.push(migration.tag);
      options.log?.(`applied migration ${migration.tag}`);
    } catch (error) {
      // Another instance may have applied it first: then our batch failed whole and its record is there.
      const current = await readAppliedTags(db);
      if (!current.has(migration.tag)) {
        throw new MigrationError(`Migration ${migration.tag} failed`, { cause: error });
      }
    }
    applied.add(migration.tag);
  }
  return ran;
}
