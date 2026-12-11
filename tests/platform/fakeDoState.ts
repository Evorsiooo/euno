import { DatabaseSync, type SQLInputValue } from "node:sqlite";

function createSqliteCursor<T extends Record<string, SqlStorageValue>>(
  rows: T[],
  rowsRead: number,
  rowsWritten: number,
): SqlStorageCursor<T> {
  let index = 0;
  return {
    columnNames: rows[0] ? Object.keys(rows[0]) : [],
    get rowsRead() { return rowsRead; },
    get rowsWritten() { return rowsWritten; },
    next(): IteratorResult<T, undefined> {
      const row = rows[index];
      if (row === undefined) return { done: true, value: undefined };
      index += 1;
      return { done: false, value: row };
    },
    toArray: () => rows.slice(index),
    one(): T {
      const first = rows[0];
      if (rows.length !== 1 || first === undefined) throw new Error(`Expected 1 row, got ${rows.length}`);
      return first;
    },
    close: () => {},
    *raw<U extends SqlStorageValue[]>(): IterableIterator<U> {
      for (const row of rows) yield Object.values(row) as U;
    },
    [Symbol.iterator]: () => rows[Symbol.iterator](),
    [Symbol.dispose]: () => {},
  };
}

export function createFakeDoState(): { state: DurableObjectState; db: DatabaseSync } {
  const db = new DatabaseSync(":memory:");
  const sql = {
    exec<T extends Record<string, SqlStorageValue>>(query: string, ...bindings: SqlStorageValue[]): SqlStorageCursor<T> {
      if (bindings.length === 0 && query.trim().replace(/;+$/, "").includes(";")) {
        db.exec(query);
        return createSqliteCursor<T>([], 0, 0);
      }
      const stmt = db.prepare(query);
      const params = bindings as SQLInputValue[];
      if (stmt.columns().length > 0) {
        const rows = stmt.all(...params).map((r) => ({ ...r }) as T);
        return createSqliteCursor<T>(rows, rows.length, 0);
      }
      const result = stmt.run(...params);
      return createSqliteCursor<T>([], 0, Number(result.changes));
    },
  } as unknown as SqlStorage;

  const storage = {
    sql,
    transactionSync<T>(closure: () => T): T {
      db.exec("BEGIN IMMEDIATE");
      try {
        const out = closure();
        db.exec("COMMIT");
        return out;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  } as unknown as DurableObjectStorage;

  const state = {
    storage,
    blockConcurrencyWhile: <T>(cb: () => Promise<T>): Promise<T> => cb(),
  } as unknown as DurableObjectState;

  return { state, db };
}
