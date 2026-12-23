import { createClient } from "@libsql/client";
import { describe, expect, it } from "vitest";
import { LibsqlDatabase } from "../../platform/adapters/libsql/LibsqlDatabase";
import { declareUsage, LIBSQL_USAGE_SOURCES, MetricRegistry, NODE_USAGE_SOURCES, STORAGE_USAGE_SOURCES, DURABLE_OBJECTS_USAGE_SOURCES } from "../../platform/adapters/usage";
import { overLimit } from "../../worker/usageGate";
import type { UsageCheckRequest, UsageDecision } from "../../platform/contracts";

const decision = (request: UsageCheckRequest, allowed: boolean): UsageDecision => ({ metric: request.metric, provider: request.provider, state: allowed ? "ok" : "hard", allowed, shedOptional: !allowed, enforced: true, used: 0, softLimit: null, hardLimit: null });

describe("counting and refusing at limits", () => {
  it("declares every source once", () => {
    const registry = new MetricRegistry();
    declareUsage(registry, [...STORAGE_USAGE_SOURCES, ...LIBSQL_USAGE_SOURCES, ...NODE_USAGE_SOURCES, ...DURABLE_OBJECTS_USAGE_SOURCES]);
    expect(registry.list()).toHaveLength(7);
  });

  it("counts the rows a libSQL database returns and changes", async () => {
    const rows: [number, number][] = [];
    const database = new LibsqlDatabase(createClient({ url: ":memory:" }), { onRows: (read, written) => rows.push([read, written]) });
    await database.execute("CREATE TABLE t (n INTEGER)");
    rows.length = 0;
    await database.execute("INSERT INTO t (n) VALUES (1), (2)");
    await database.query("SELECT n FROM t");
    await database.batch([{ sql: "UPDATE t SET n = n + 1", params: [] }]);
    expect(rows).toEqual([[0, 2], [2, 0], [0, 2]]);
  });

  it("asks only the sources of the metrics the work costs, and refuses when one says no", async () => {
    const asked: string[] = [];
    const sources = () => [{ metric: "db.rows_written", provider: "a" }, { metric: "storage.writes", provider: "b" }, { metric: "voice.minutes", provider: "c" }];
    const answer = (full: string) => (request: UsageCheckRequest) => {
      asked.push(request.provider);
      return Promise.resolve(decision(request, request.provider !== full));
    };
    expect(await overLimit({ sources, check: answer("none") }, { "db.rows_written": 1, "storage.writes": 1 })).toBe(false);
    expect(asked).toEqual(["a", "b"]);
    expect(await overLimit({ sources, check: answer("b") }, { "storage.writes": 1 })).toBe(true);
  });

  it("never stops the station when the limits cannot be read", async () => {
    const check = () => Promise.reject(new Error("down"));
    expect(await overLimit({ sources: () => [{ metric: "storage.writes", provider: "a" }], check }, { "storage.writes": 1 })).toBe(false);
  });
});
