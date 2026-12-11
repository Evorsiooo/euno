import { createClient } from "@libsql/client";
import { describe, expect, it } from "vitest";
import { LibsqlDatabase } from "../../platform/adapters/libsql";

/**
 * Runs the adapter against a REAL Turso database. Skipped unless `TURSO_TEST_URL` and
 * `TURSO_TEST_AUTH_TOKEN` are set (use a throwaway database: the test creates and drops one
 * table of its own). Until someone runs it, Turso over HTTP is UNKNOWN (roadmap, Phase 2 step 8).
 */
const url = process.env.TURSO_TEST_URL;
const authToken = process.env.TURSO_TEST_AUTH_TOKEN;

describe.skipIf(url === undefined || url === "")("LibsqlDatabase on real Turso", () => {
  it("batches atomically, upserts with RETURNING, and counts written rows", async () => {
    const client = createClient({ url: url ?? "", ...(authToken === undefined ? {} : { authToken }) });
    const table = `euno_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
    const db = new LibsqlDatabase(client);
    try {
      await db.execute(`CREATE TABLE ${table} (id TEXT PRIMARY KEY, n INTEGER NOT NULL)`);
      await db.execute(`INSERT INTO ${table} (id, n) VALUES (?, ?)`, ["dup", true]);
      await expect(
        db.batch([
          { sql: `INSERT INTO ${table} (id, n) VALUES (?, ?)`, params: ["x", 1] },
          { sql: `INSERT INTO ${table} (id, n) VALUES (?, ?)`, params: ["dup", 1] },
        ]),
      ).rejects.toThrow();
      expect((await db.query(`SELECT id FROM ${table}`)).rows).toEqual([{ id: "dup" }]);
      const upsert = await db.query<{ n: number }>(
        `INSERT INTO ${table} (id, n) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET n = n + 1 RETURNING n`,
        ["dup", 1],
      );
      expect(upsert.rows).toEqual([{ n: 2 }]);
      expect(await db.batch([{ sql: `UPDATE ${table} SET n = 5`, params: [] }])).toEqual([{ rowsWritten: 1 }]);
    } finally {
      await db.execute(`DROP TABLE IF EXISTS ${table}`);
      client.close();
    }
  });
});
