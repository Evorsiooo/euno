import { createClient } from "@libsql/client";
import { describe, expect, it } from "vitest";
import { BUNDLED_MIGRATIONS } from "../../platform/db/bundledMigrations";
import { splitMigration } from "../../platform/db/migrator";

describe("the Music manager migration", () => {
  it("keeps accounts and reset codes, and allows the new role", async () => {
    const db = createClient({ url: ":memory:" });
    await db.execute("PRAGMA foreign_keys=ON");
    const at = BUNDLED_MIGRATIONS.findIndex((m) => m.tag === "0029_music_manager_role");
    const apply = (from: number, to: number) => BUNDLED_MIGRATIONS.slice(from, to).reduce(async (done, m) => (await done, void (await db.batch(splitMigration(m.sql), "write"))), Promise.resolve());
    await apply(0, at);
    await db.execute("INSERT INTO users VALUES ('u1', 'dee', 'h', 'dj', '\"all\"', 1, 1)");
    await db.execute("INSERT INTO password_reset_codes (code_hash, user_id, expires_at_utc_ms) VALUES ('c', 'u1', 9)");
    await apply(at, at + 1);
    expect((await db.execute("SELECT role FROM users")).rows.map((r) => r.role)).toEqual(["dj"]);
    expect((await db.execute("SELECT code_hash FROM password_reset_codes")).rows).toHaveLength(1);
    await db.execute("UPDATE users SET role = 'manager' WHERE id = 'u1'");
    await expect(db.execute("UPDATE users SET role = 'owner' WHERE id = 'u1'")).rejects.toThrow();
    // Still tied to its account.
    await db.execute("DELETE FROM users WHERE id = 'u1'");
    expect((await db.execute("SELECT code_hash FROM password_reset_codes")).rows).toHaveLength(0);
  });
});
