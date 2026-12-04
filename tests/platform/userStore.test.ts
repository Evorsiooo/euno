import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SqlUserStore } from "../../platform/adapters/auth";
import { LocalDatabase } from "../../platform/adapters/local";
import type { NewUser } from "../../platform/contracts";

const NOW = 1_700_000_000_000;
const FILES = ["0000_married_madrox.sql", "0001_dapper_harry_osborn.sql", "0002_tidy_goblin_queen.sql", "0003_auth_roles_no_email.sql"];

function migrate(db: LocalDatabase, files: readonly string[]): void {
  for (const file of files) {
    const sql = readFileSync(new URL(`../../drizzle/migrations/${file}`, import.meta.url), "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) db.execRaw(statement);
  }
}

function freshStore(): { db: LocalDatabase; store: SqlUserStore } {
  const db = new LocalDatabase();
  migrate(db, FILES);
  return { db, store: new SqlUserStore(db, () => NOW) };
}

const dj: NewUser = { id: "u1", username: "dj-one", passwordHash: "hash-1", role: "dj", channels: { kind: "channels", channelIds: ["main"] } };

describe("SqlUserStore (real migrations on SQLite)", () => {
  it("creates and finds an account by id and by exact username", async () => {
    const { store } = freshStore();
    expect(await store.create(dj)).toBe("created");
    const expected = { ...dj, createdAtUtcMs: NOW, updatedAtUtcMs: NOW };
    expect(await store.findById("u1")).toEqual(expected);
    expect(await store.findByUsername("dj-one")).toEqual(expected);
    expect(await store.findByUsername("DJ-ONE")).toBeNull();
    expect(await store.findById("nope")).toBeNull();
  });

  it("stores the all-channels scope and reads it back", async () => {
    const { store } = freshStore();
    await store.create({ ...dj, id: "a1", username: "boss", role: "admin", channels: { kind: "all" } });
    expect((await store.findById("a1"))?.channels).toEqual({ kind: "all" });
  });

  it("refuses a second account with the same username and leaves the first untouched", async () => {
    const { store } = freshStore();
    await store.create(dj);
    expect(await store.create({ ...dj, id: "u2", passwordHash: "other", role: "admin" })).toBe("username_taken");
    expect(await store.findById("u2")).toBeNull();
    expect(await store.findById("u1")).toMatchObject({ role: "dj", passwordHash: "hash-1" });
  });

  it("has no email column", async () => {
    const { db } = freshStore();
    const columns = (await db.query<{ name: string }>("SELECT name FROM pragma_table_info('users')")).rows.map((r) => r.name);
    expect(columns).toEqual(["id", "username", "password_hash", "role", "channels_json", "created_at_utc_ms", "updated_at_utc_ms"]);
  });

  it("rejects an unknown role in the database itself", async () => {
    const { db } = freshStore();
    await expect(
      db.execute("INSERT INTO users (id, username, password_hash, role, channels_json, created_at_utc_ms, updated_at_utc_ms) VALUES ('x','x','h','root','\"all\"',1,1)"),
    ).rejects.toThrow();
  });

  it("treats a row that does not parse as no account", async () => {
    const { db, store } = freshStore();
    const insert = (id: string, role: string, channels: string): Promise<unknown> =>
      db.execute("INSERT INTO users (id, username, password_hash, role, channels_json, created_at_utc_ms, updated_at_utc_ms) VALUES (?,?,?,?,?,1,1)", [id, id, "h", role, channels]);
    await insert("old-star", "admin", '["*"]');
    await insert("bad-json", "admin", "not json");
    await insert("bad-shape", "admin", "{}");
    for (const id of ["old-star", "bad-json", "bad-shape"]) {
      expect(await store.findById(id)).toBeNull();
      expect(await store.findByUsername(id)).toBeNull();
    }
  });
});

describe("migration 0003 on existing data", () => {
  it("drops email, turns the old '*' entry into 'all', and demotes an unknown role to listener", async () => {
    const db = new LocalDatabase();
    migrate(db, FILES.slice(0, 3));
    const insert = (id: string, role: string, channels: string): Promise<unknown> =>
      db.execute(
        "INSERT INTO users (id, username, email, password_hash, role, allowed_channel_ids_json, created_at_utc_ms, updated_at_utc_ms) VALUES (?,?,?,?,?,?,1,2)",
        [id, id, `${id}@example.test`, "h", role, channels],
      );
    await insert("a", "admin", '["*"]');
    await insert("b", "dj", '["main","chill"]');
    await insert("c", "wizard", "[]");
    migrate(db, FILES.slice(3));
    const store = new SqlUserStore(db);
    expect(await store.findById("a")).toMatchObject({ role: "admin", channels: { kind: "all" }, createdAtUtcMs: 1, updatedAtUtcMs: 2 });
    expect(await store.findById("b")).toMatchObject({ role: "dj", channels: { kind: "channels", channelIds: ["main", "chill"] } });
    expect(await store.findById("c")).toMatchObject({ role: "listener", channels: { kind: "channels", channelIds: [] } });
    // the unique username index survives the table rebuild
    expect(await store.create({ ...dj, username: "a" })).toBe("username_taken");
  });
});
