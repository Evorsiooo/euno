import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LocalDatabase } from "../../platform/adapters/local";
import { BUNDLED_MIGRATIONS } from "../../platform/db/bundledMigrations";
import { MigrationError, applyMigrations, splitMigration, type Migration } from "../../platform/db/migrator";
import { loadOrCreateSecret, SecretStoreError } from "../../platform/db/generatedSecrets";

const TABLES = `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`;

describe("bundled migrations", () => {
  it("are exactly the SQL files in drizzle/migrations, in order (run `npm run db:bundle` if this fails)", () => {
    const files = readdirSync("drizzle/migrations").filter((n) => n.endsWith(".sql")).sort();
    expect(BUNDLED_MIGRATIONS.map((m) => m.tag)).toEqual(files.map((n) => n.slice(0, -4)));
    for (const file of files) {
      expect(BUNDLED_MIGRATIONS.find((m) => m.tag === file.slice(0, -4))?.sql).toBe(readFileSync(`drizzle/migrations/${file}`, "utf8"));
    }
  });
});

describe("splitMigration", () => {
  it("splits on statement breakpoints and drops empty and comment-only parts", () => {
    expect(splitMigration("A;--> statement-breakpoint\n-- only a note\n--> statement-breakpoint\n  \nB;")).toEqual(["A;", "B;"]);
    expect(splitMigration("-- note\nINSERT 1;")).toEqual(["-- note\nINSERT 1;"]);
  });
});

describe("applyMigrations", () => {
  it("builds the whole schema on an empty database and records each migration", async () => {
    const db = new LocalDatabase();
    const ran = await applyMigrations(db, BUNDLED_MIGRATIONS, { nowFn: () => 42 });
    expect(ran).toEqual(BUNDLED_MIGRATIONS.map((m) => m.tag));
    const tables = (await db.query<{ name: string }>(TABLES)).rows.map((r) => r.name);
    expect(tables).toEqual(expect.arrayContaining(["users", "app_settings", "rate_limits", "voice_sessions", "password_reset_codes", "schema_migrations"]));
    const rows = await db.query<{ tag: string; applied_at_utc_ms: number }>("SELECT * FROM schema_migrations");
    expect(rows.rows).toHaveLength(BUNDLED_MIGRATIONS.length);
    expect(rows.rows.every((r) => r.applied_at_utc_ms === 42)).toBe(true);
  });

  it("does nothing the second time, and applies only a newly added migration", async () => {
    const db = new LocalDatabase();
    await applyMigrations(db, BUNDLED_MIGRATIONS);
    expect(await applyMigrations(db, BUNDLED_MIGRATIONS)).toEqual([]);
    const extra: Migration = { tag: "9999_extra", sql: "CREATE TABLE extra (id integer);" };
    expect(await applyMigrations(db, [...BUNDLED_MIGRATIONS, extra])).toEqual(["9999_extra"]);
  });

  it("a failing migration leaves nothing half applied and is not recorded; the next run retries it", async () => {
    const db = new LocalDatabase();
    const bad: Migration = { tag: "0001_bad", sql: "CREATE TABLE half (id integer);--> statement-breakpoint\nCREATE TABLE half (id integer);" };
    await expect(applyMigrations(db, [bad])).rejects.toBeInstanceOf(MigrationError);
    expect((await db.query(TABLES)).rows.map((r) => r["name"])).toEqual(["schema_migrations"]);
    const fixed: Migration = { tag: "0001_bad", sql: "CREATE TABLE half (id integer);" };
    expect(await applyMigrations(db, [fixed])).toEqual(["0001_bad"]);
  });

  it("many instances starting together end with one applied copy and no error", async () => {
    const db = new LocalDatabase();
    const results = await Promise.all(Array.from({ length: 6 }, () => applyMigrations(db, BUNDLED_MIGRATIONS)));
    expect(results.flat().sort()).toEqual(BUNDLED_MIGRATIONS.map((m) => m.tag).sort());
    expect((await db.query("SELECT tag FROM schema_migrations")).rows).toHaveLength(BUNDLED_MIGRATIONS.length);
  });

  it("two racing instances: the loser sees the winner's record and carries on", async () => {
    const db = new LocalDatabase();
    const slow: Migration = { tag: "0001_a", sql: "CREATE TABLE a (id integer);" };
    const [first, second] = await Promise.all([applyMigrations(db, [slow]), applyMigrations(db, [slow])]);
    expect([...first, ...second]).toEqual(["0001_a"]);
  });

  it("adopts the record of an earlier `wrangler d1 migrations apply` instead of creating tables twice", async () => {
    const db = new LocalDatabase();
    const early = BUNDLED_MIGRATIONS.slice(0, 3);
    for (const m of early) for (const s of splitMigration(m.sql)) await db.execute(s);
    await db.execute("CREATE TABLE d1_migrations (id integer primary key autoincrement, name text unique, applied_at timestamp)");
    for (const m of early) await db.execute("INSERT INTO d1_migrations (name) VALUES (?)", [`${m.tag}.sql`]);
    expect(await applyMigrations(db, BUNDLED_MIGRATIONS)).toEqual(BUNDLED_MIGRATIONS.slice(3).map((m) => m.tag));
  });

  it("refuses, before running anything, a migration larger than one batch; and duplicate tags", async () => {
    const db = new LocalDatabase(":memory:", { maxBatchSize: 2 });
    const big: Migration = { tag: "0001_big", sql: "CREATE TABLE a (x);--> statement-breakpoint\nCREATE TABLE b (x);" };
    await expect(applyMigrations(db, [big])).rejects.toThrow(/allows 2/);
    expect((await db.query(TABLES)).rows.map((r) => r["name"])).toEqual(["schema_migrations"]);
    await expect(applyMigrations(db, [big, big])).rejects.toThrow(/share a tag/);
  });
});

describe("loadOrCreateSecret", () => {
  async function dbWithSettings(): Promise<LocalDatabase> {
    const db = new LocalDatabase();
    await applyMigrations(db, BUNDLED_MIGRATIONS);
    return db;
  }

  it("makes a long random secret once and returns the same one after", async () => {
    const db = await dbWithSettings();
    const a = await loadOrCreateSecret(db, "session");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await loadOrCreateSecret(db, "session")).toBe(a);
    expect(await loadOrCreateSecret(db, "ipHash")).not.toBe(a);
  });

  it("instances starting together all get one value", async () => {
    const db = await dbWithSettings();
    const values = await Promise.all(Array.from({ length: 8 }, () => loadOrCreateSecret(db, "session")));
    expect(new Set(values).size).toBe(1);
  });

  it("refuses a stored value that is unreadable or too short", async () => {
    const db = await dbWithSettings();
    await db.execute("INSERT INTO app_settings (key, value_json, updated_at_utc_ms) VALUES ('secret.session', '\"short\"', 0)");
    await expect(loadOrCreateSecret(db, "session")).rejects.toBeInstanceOf(SecretStoreError);
    await db.execute("UPDATE app_settings SET value_json = '{oops' WHERE key = 'secret.session'");
    await expect(loadOrCreateSecret(db, "session")).rejects.toBeInstanceOf(SecretStoreError);
  });

  it("the settings routes' group listing never includes the secrets", async () => {
    const db = await dbWithSettings();
    await loadOrCreateSecret(db, "session");
    const { SettingsService } = await import("../../platform/adapters/settings");
    const service = new SettingsService(db);
    expect(JSON.stringify(await service.getAll())).not.toMatch(/[0-9a-f]{64}/);
  });
});
