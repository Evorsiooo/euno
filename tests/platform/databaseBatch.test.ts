import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { CloudflareD1Database } from "../../platform/adapters/cloudflare/D1Database";
import { openLibsql } from "./libsqlHelper";
import { LocalDatabase } from "../../platform/adapters/local/LocalDatabase";
import { DatabaseBatchLimitError, type Database } from "../../platform/contracts";
import { batchInParts } from "../../platform/db/batchInParts";

const INSERT = "INSERT INTO items (id, active) VALUES (?, ?)";
const SCHEMA = "CREATE TABLE items (id TEXT PRIMARY KEY, active INTEGER NOT NULL)";

/**
 * Minimal D1 stand-in over node:sqlite. It follows the documented D1 behaviour that one
 * `batch()` call is a single transaction. It cannot prove D1 itself rolls back; it proves
 * the adapter hands the whole batch to one `batch()` call and reads the results correctly.
 */
function fakeD1(sqlite: DatabaseSync) {
  const calls = { batch: 0, prepare: 0 };
  const stmt = (sql: string, bound: SQLInputValue[] = []) => ({
    bind: (...params: SQLInputValue[]) => stmt(sql, params),
    all: async () => ({
      results: sqlite.prepare(sql).all(...bound),
      meta: { changes: 0 },
    }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...bound).changes) } }),
  });
  const binding = {
    prepare: (sql: string) => {
      calls.prepare += 1;
      return stmt(sql);
    },
    batch: async (stmts: ReturnType<typeof stmt>[]) => {
      calls.batch += 1;
      sqlite.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        sqlite.exec("COMMIT");
        return out;
      } catch (err) {
        sqlite.exec("ROLLBACK");
        throw err;
      }
    },
  };
  return { binding: binding as unknown as D1Database, calls };
}

function makeD1(maxBatchSize?: number) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(SCHEMA);
  const fake = fakeD1(sqlite);
  return { db: new CloudflareD1Database(fake.binding, { maxBatchSize }), calls: fake.calls, sqlite };
}

function makeLocal(maxBatchSize?: number) {
  const db = new LocalDatabase(":memory:", { maxBatchSize });
  db.execRaw(SCHEMA);
  return db;
}

async function count(db: Database): Promise<number> {
  return (await db.query<{ n: number }>("SELECT COUNT(*) AS n FROM items")).rows[0]?.n ?? -1;
}

type Made = { db: Database; cleanup: () => void; calls?: { batch: number }; ready?: Promise<unknown> };
const adapters: [string, () => Made][] = [
  ["CloudflareD1Database", () => {
    const d1 = makeD1(3);
    return { db: d1.db, cleanup: () => undefined, calls: d1.calls };
  }],
  ["LocalDatabase", () => {
    const db = makeLocal(3);
    return { db, cleanup: () => db.close() };
  }],
  ["LibsqlDatabase (real libSQL engine, local file)", () => {
    const opened = openLibsql(3, SCHEMA);
    return { db: opened.db, cleanup: opened.cleanup, ready: opened.ready };
  }],
];

describe.each(adapters)("Database.batch contract: %s", (_name, make) => {
  it("returns per-statement rowsWritten in order and an empty result for an empty batch", async () => {
    const { db, cleanup, ready } = make();
    await ready;
    try {
      expect(await db.batch([])).toEqual([]);
      const out = await db.batch([
        { sql: INSERT, params: ["a", true] },
        { sql: INSERT, params: ["b", false] },
      ]);
      expect(out).toEqual([{ rowsWritten: 1 }, { rowsWritten: 1 }]);
      const rows = await db.query<{ id: string; active: number }>("SELECT id, active FROM items ORDER BY id");
      expect(rows.rows).toEqual([{ id: "a", active: 1 }, { id: "b", active: 0 }]);
    } finally {
      cleanup();
    }
  });

  it("applies none of the writes when one statement fails", async () => {
    const { db, cleanup, ready } = make();
    await ready;
    try {
      await db.execute(INSERT, ["dup", true]);
      await expect(
        db.batch([
          { sql: INSERT, params: ["x", true] },
          { sql: INSERT, params: ["dup", true] },
        ]),
      ).rejects.toThrow();
      expect(await count(db)).toBe(1);
    } finally {
      cleanup();
    }
  });

  it("rejects a batch over maxBatchSize before running anything, and accepts one at the limit", async () => {
    const { db, cleanup, calls, ready } = make();
    await ready;
    try {
      expect(db.maxBatchSize).toBe(3);
      const stmts = (n: number) =>
        Array.from({ length: n }, (_, i) => ({ sql: INSERT, params: [`k${i}`, true] }));
      const err = await db.batch(stmts(4)).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(DatabaseBatchLimitError);
      expect(err).toMatchObject({ statementCount: 4, maxBatchSize: 3 });
      expect(await count(db)).toBe(0);
      expect(calls?.batch ?? 0).toBe(0);
      expect(await db.batch(stmts(3))).toHaveLength(3);
      expect(await count(db)).toBe(3);
    } finally {
      cleanup();
    }
  });
});

describe("CloudflareD1Database", () => {
  it("sends a whole batch in one D1 batch call and exposes no interactive transaction", async () => {
    const { db, calls } = makeD1();
    await db.batch(Array.from({ length: 100 }, (_, i) => ({ sql: INSERT, params: [`k${i}`, false] })));
    expect(calls.batch).toBe(1);
    expect("transaction" in db).toBe(false);
  });

  it("defaults the cap to 100 and rejects invalid caps", async () => {
    expect(makeD1().db.maxBatchSize).toBe(100);
    const sqlite = new DatabaseSync(":memory:");
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      expect(() => new CloudflareD1Database(fakeD1(sqlite).binding, { maxBatchSize: bad })).toThrow(RangeError);
    }
    expect(() => new CloudflareD1Database(undefined as unknown as D1Database)).toThrow();
  });

  it("binds booleans as 0/1 on query and execute", async () => {
    const { db } = makeD1();
    await db.execute(INSERT, ["t", true]);
    await db.execute(INSERT, ["f", false]);
    const rows = await db.query<{ id: string; active: number }>("SELECT id, active FROM items ORDER BY id");
    expect(rows.rows).toEqual([{ id: "f", active: 0 }, { id: "t", active: 1 }]);
  });
});

describe("LocalDatabase", () => {
  it("has no batch limit by default and rejects invalid caps", () => {
    const db = new LocalDatabase();
    try {
      expect(db.maxBatchSize).toBe(Number.POSITIVE_INFINITY);
    } finally {
      db.close();
    }
    for (const bad of [0, -1, Number.NaN]) {
      expect(() => new LocalDatabase(":memory:", { maxBatchSize: bad })).toThrow(RangeError);
    }
  });

  it("keeps a plain write out of another caller's open transaction", async () => {
    const db = makeLocal();
    try {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let started: () => void = () => undefined;
      const inTx = new Promise<void>((resolve) => {
        started = resolve;
      });
      const tx = db.transaction(async (inner) => {
        await inner.execute(INSERT, ["in-tx", true]);
        started();
        await gate;
        throw new Error("abort");
      });
      await inTx;
      const plain = db.execute(INSERT, ["plain", true]);
      release();
      await expect(tx).rejects.toThrow("abort");
      await plain;
      const ids = (await db.query<{ id: string }>("SELECT id FROM items")).rows.map((r) => r.id);
      expect(ids).toEqual(["plain"]);
    } finally {
      db.close();
    }
  });

  it("serializes a plain read behind a running transaction", async () => {
    const db = makeLocal();
    try {
      const order: string[] = [];
      const tx = db.transaction(async (inner) => {
        await inner.execute(INSERT, ["a", true]);
        await new Promise((r) => setTimeout(r, 10));
        order.push("tx-done");
      });
      const read = db.query("SELECT id FROM items").then((r) => {
        order.push(`read-${r.rows.length}`);
      });
      await Promise.all([tx, read]);
      expect(order).toEqual(["tx-done", "read-1"]);
    } finally {
      db.close();
    }
  });
});

describe("batchInParts with a cap below the work", () => {
  it("writes everything, in order, in as many batches as needed", async () => {
    const db = makeLocal(3);
    const results = await batchInParts(db, Array.from({ length: 8 }, (_, i) => ({ sql: INSERT, params: [`item-${i}`, 1] })));
    expect(results).toHaveLength(8);
    expect(await count(db)).toBe(8);
  });
});
