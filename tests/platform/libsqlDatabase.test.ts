import { describe, expect, it, vi } from "vitest";
import { LibsqlDatabase, type LibsqlClientLike } from "../../platform/adapters/libsql";
import { DatabaseBatchLimitError } from "../../platform/contracts";

function fakeClient(rowsAffected = 3) {
  const execute = vi.fn(async () => ({
    columns: ["id", "n"],
    columnTypes: [],
    rows: [["a", 1], ["b", 2]],
    rowsAffected,
    lastInsertRowid: undefined,
    toJSON: () => ({}),
  }));
  const batch = vi.fn(async (...args: unknown[]) =>
    (args[0] as unknown[]).map(() => ({ columns: [], columnTypes: [], rows: [], rowsAffected, lastInsertRowid: undefined, toJSON: () => ({}) })),
  );
  return { client: { execute, batch } as unknown as LibsqlClientLike, execute, batch };
}

describe("LibsqlDatabase (the adapter's own rules, with a fake client)", () => {
  it("turns rows into plain objects, sends no arguments by default and reports rows written", async () => {
    const { client, execute } = fakeClient();
    const db = new LibsqlDatabase(client);
    expect(await db.query("SELECT 1")).toEqual({ rows: [{ id: "a", n: 1 }, { id: "b", n: 2 }], rowsWritten: 3 });
    expect(await db.execute("UPDATE t SET n = 1")).toEqual({ rowsWritten: 3 });
    expect(execute).toHaveBeenNthCalledWith(1, { sql: "SELECT 1", args: [] });
    expect(execute).toHaveBeenNthCalledWith(2, { sql: "UPDATE t SET n = 1", args: [] });
  });

  it("stores booleans as 0 and 1 and passes other values through", async () => {
    const { client, execute } = fakeClient();
    const db = new LibsqlDatabase(client);
    const bytes = new Uint8Array([1]);
    await db.execute("X", [true, false, "s", 5, null, bytes]);
    expect(execute).toHaveBeenCalledWith({ sql: "X", args: [1, 0, "s", 5, null, bytes] });
  });

  it("runs a batch as one write batch, and an empty batch not at all", async () => {
    const { client, batch } = fakeClient(1);
    const db = new LibsqlDatabase(client);
    expect(await db.batch([])).toEqual([]);
    expect(batch).not.toHaveBeenCalled();
    expect(await db.batch([{ sql: "A", params: [true] }, { sql: "B", params: [] }])).toEqual([{ rowsWritten: 1 }, { rowsWritten: 1 }]);
    expect(batch).toHaveBeenCalledWith([{ sql: "A", args: [1] }, { sql: "B", args: [] }], "write");
  });

  it("refuses an oversized batch before calling the client, and checks its own limit", async () => {
    const { client, batch } = fakeClient();
    const db = new LibsqlDatabase(client, { maxBatchSize: 1 });
    expect(db.maxBatchSize).toBe(1);
    await expect(db.batch([{ sql: "A", params: [] }, { sql: "B", params: [] }])).rejects.toBeInstanceOf(DatabaseBatchLimitError);
    expect(batch).not.toHaveBeenCalled();
    expect(new LibsqlDatabase(client).maxBatchSize).toBe(Number.POSITIVE_INFINITY);
    expect(() => new LibsqlDatabase(client, { maxBatchSize: 0 })).toThrow("maxBatchSize must be >= 1");
    expect(() => new LibsqlDatabase(client, { maxBatchSize: Number.NaN })).toThrow(RangeError);
    expect(new LibsqlDatabase(client, { maxBatchSize: 1 }).maxBatchSize).toBe(1);
  });
});
