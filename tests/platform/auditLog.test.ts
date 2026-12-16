import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SqlAuditLog } from "../../platform/adapters/audit";
import { LocalDatabase } from "../../platform/adapters/local";
import type { NewAuditEntry } from "../../platform/contracts";

function fresh(): SqlAuditLog {
  const db = new LocalDatabase();
  const sql = readFileSync(new URL("../../drizzle/migrations/0007_audit_log.sql", import.meta.url), "utf8");
  for (const statement of sql.split("--> statement-breakpoint")) db.execRaw(statement);
  return new SqlAuditLog(db);
}
const entry = (atUtcMs: number, target: string, actorName = "admin"): NewAuditEntry => ({
  atUtcMs, actorId: null, actorName, actorKind: "user", action: "account.create", target,
});
const NEVER = 0;

describe("SqlAuditLog (the real migration on SQLite)", () => {
  it("pages entries with the same time one by one, newest write first, losing none", async () => {
    const log = fresh();
    for (const t of ["a", "b", "c", "d"]) await log.record(entry(1000, t), NEVER);
    const seen: string[] = [];
    let before: { atUtcMs: number; id: number } | undefined;
    for (let i = 0; i < 6; i++) {
      const page = await log.list({ limit: 1, ...(before === undefined ? {} : { before }) });
      const row = page[0];
      if (row === undefined) break;
      seen.push(row.target ?? "");
      before = { atUtcMs: row.atUtcMs, id: row.id };
    }
    expect(seen).toEqual(["d", "c", "b", "a"]);
  });

  it("orders by time first, then by write order", async () => {
    const log = fresh();
    await log.record(entry(2000, "late"), NEVER);
    await log.record(entry(1000, "early-written-last"), NEVER);
    expect((await log.list({ limit: 10 })).map((r) => r.target)).toEqual(["late", "early-written-last"]);
  });

  it("includes the start time and leaves out the end time", async () => {
    const log = fresh();
    for (const [t, name] of [[999, "before"], [1000, "start"], [1999, "inside"], [2000, "end"]] as const) await log.record(entry(t, name), NEVER);
    expect((await log.list({ limit: 10, fromUtcMs: 1000, toUtcMs: 2000 })).map((r) => r.target)).toEqual(["inside", "start"]);
  });

  it("filters by the exact name", async () => {
    const log = fresh();
    await log.record(entry(1, "x", "ann"), NEVER);
    await log.record(entry(2, "y", "bob"), NEVER);
    expect((await log.list({ limit: 10, actorName: "ann" })).map((r) => r.target)).toEqual(["x"]);
  });

  it("removes entries strictly older than the cut-off, and keeps one exactly at it", async () => {
    const log = fresh();
    await log.record(entry(100, "old"), NEVER);
    await log.record(entry(200, "edge"), NEVER);
    await log.record(entry(300, "new"), 200);
    expect((await log.list({ limit: 10 })).map((r) => r.target)).toEqual(["new", "edge"]);
  });
});
