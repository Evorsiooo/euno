import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { ExpiredDataSweeper } from "../../platform/adapters/cleanup";
import { SqlCoordinator } from "../../platform/adapters/coordinator";
import { LocalDatabase, LocalObjectStorage } from "../../platform/adapters/local";
import { DatabaseBatchLimitError, type Database, type SqlParam } from "../../platform/contracts";

const T0 = 1_700_000_000_000;

function openDb(maxBatchSize?: number): LocalDatabase {
  const db = new LocalDatabase(":memory:", maxBatchSize === undefined ? {} : { maxBatchSize });
  for (const file of ["0000_married_madrox.sql", "0001_dapper_harry_osborn.sql", "0002_tidy_goblin_queen.sql", "0004_sql_coordinator_tables.sql", "0013_studio_sessions_and_lease_epoch.sql"]) {
    db.execRaw(fs.readFileSync(`drizzle/migrations/${file}`, "utf8").replaceAll("--> statement-breakpoint", ""));
  }
  return db;
}

function build(maxBatchSize?: number) {
  const clock = { now: T0 };
  const db = openDb(maxBatchSize);
  return { clock, db, coord: new SqlCoordinator({ db, nowFn: () => clock.now }) };
}

const lease = async (db: LocalDatabase) =>
  (await db.query<{ holder_id: string; session_id: string; acquired_at_utc_ms: number; expires_at_utc_ms: number; epoch: number }>("SELECT * FROM channel_leases")).rows;

describe("SqlCoordinator", () => {
  it("keeps the first acquire time while the same holder re-acquires, and resets it on takeover", async () => {
    const { clock, db, coord } = build();
    await coord.acquireLease({ channelId: "c", holderId: "a", ttlSeconds: 10 });
    clock.now = T0 + 5_000;
    await coord.acquireLease({ channelId: "c", holderId: "a", ttlSeconds: 10 });
    expect(await lease(db)).toEqual([{ channel_id: "c", holder_id: "a", session_id: "a", acquired_at_utc_ms: T0, expires_at_utc_ms: T0 + 15_000, epoch: T0 }]);
    clock.now = T0 + 20_000;
    await coord.acquireLease({ channelId: "c", holderId: "a", ttlSeconds: 10 });
    expect((await lease(db))[0]?.acquired_at_utc_ms).toBe(T0 + 20_000);
    clock.now = T0 + 40_000;
    await coord.acquireLease({ channelId: "c", holderId: "b", ttlSeconds: 10 });
    expect(await lease(db)).toMatchObject([{ holder_id: "b", session_id: "b", acquired_at_utc_ms: T0 + 40_000 }]);
  });

  it("never lets a renewal or release change a lease of another holder or channel", async () => {
    const { clock, db, coord } = build();
    await coord.acquireLease({ channelId: "c1", holderId: "a", ttlSeconds: 10 });
    await coord.acquireLease({ channelId: "c2", holderId: "b", ttlSeconds: 10 });
    expect((await coord.renewLease({ channelId: "c1", holderId: "b", ttlSeconds: 99 })).acquired).toBe(false);
    expect(await coord.releaseLease("c1", "b")).toBe(false);
    expect((await db.query("SELECT 1 FROM channel_leases")).rows).toHaveLength(2);
    clock.now = T0 + 30_000;
    // Another holder's expired lease reads as free, not as held.
    expect(await coord.renewLease({ channelId: "c1", holderId: "b", ttlSeconds: 10 })).toEqual({ acquired: false, currentHolderId: null, expiresAtUtcMs: 0, epoch: 0 });
    expect(await coord.forceReleaseLease("c1")).toBe(false);
  });

  it("treats a lease as over at the exact moment it expires, and refuses empty ids", async () => {
    const { clock, coord } = build();
    await coord.acquireLease({ channelId: "c", holderId: "a", ttlSeconds: 10 });
    clock.now = T0 + 10_000;
    expect(await coord.renewLease({ channelId: "c", holderId: "b", ttlSeconds: 10 })).toEqual({ acquired: false, currentHolderId: null, expiresAtUtcMs: 0, epoch: 0 });
    expect(await coord.forceReleaseLease("c")).toBe(false);
    await expect(coord.forceReleaseLease(" ")).rejects.toThrow("non-empty");
    await expect(coord.releaseLease("c", " ")).rejects.toThrow("non-empty");
    await expect(coord.acquireLease({ channelId: " ", holderId: "a", ttlSeconds: 1 })).rejects.toThrow("channelId");
    await expect(coord.acquireLease({ channelId: "c", holderId: " ", ttlSeconds: 1 })).rejects.toThrow("holderId");
  });

  it("lets only the allowed number of racing calls through", async () => {
    const { coord } = build();
    const req = { key: "k", maxRequests: 3, windowSeconds: 60 };
    const results = await Promise.all(Array.from({ length: 10 }, () => coord.checkAndIncrementRateLimit(req)));
    expect(results.filter((r) => r.allowed)).toHaveLength(3);
    expect(results.every((r) => r.resetAtUtcMs === T0 + 60_000)).toBe(true);
    expect(Math.min(...results.map((r) => r.remaining))).toBe(0);
  });

  it("keeps counting in separate buckets and starts a new window after the old one", async () => {
    const { clock, coord } = build();
    await coord.checkAndIncrementRateLimit({ key: "a", maxRequests: 1, windowSeconds: 10 });
    expect((await coord.checkAndIncrementRateLimit({ key: "b", maxRequests: 1, windowSeconds: 10 })).allowed).toBe(true);
    expect((await coord.checkAndIncrementRateLimit({ key: "a", maxRequests: 1, windowSeconds: 10 })).allowed).toBe(false);
    clock.now = T0 + 10_000;
    expect(await coord.checkAndIncrementRateLimit({ key: "a", maxRequests: 1, windowSeconds: 10 })).toEqual({ allowed: true, remaining: 0, resetAtUtcMs: T0 + 20_000 });
  });

  it("is cleaned up by the sweep: finished rate-limit windows go, running ones stay", async () => {
    const { clock, db, coord } = build();
    await coord.checkAndIncrementRateLimit({ key: "old", maxRequests: 1, windowSeconds: 10 });
    await coord.checkAndIncrementRateLimit({ key: "new", maxRequests: 1, windowSeconds: 100 });
    clock.now = T0 + 10_000;
    const sweeper = new ExpiredDataSweeper({ db, storage: new LocalObjectStorage({ targets: [{ targetId: "t", provider: "r2", publicBaseUrl: "https://cdn.example.com/", softCapBytes: 100, priority: 1, enabled: true }] }) });
    expect(await sweeper.runSweep(clock.now)).toEqual({ expiredUploadsSwept: 0, staleLeasesCleared: 0, expiredRateLimitsCleared: 1 });
    expect((await db.query<{ bucket_key: string }>("SELECT bucket_key FROM rate_limits")).rows).toEqual([{ bucket_key: "new" }]);
  });

  it("writes an empty usage list as nothing and refuses a list longer than one batch, writing nothing", async () => {
    const { coord } = build(2);
    await coord.addUsage([], T0);
    const three = ["a", "b", "c"].map((provider) => ({ metric: "http.requests", provider, window: "day" as const, amount: 1 }));
    await expect(coord.addUsage(three, T0)).rejects.toBeInstanceOf(DatabaseBatchLimitError);
    expect(await coord.readCurrentUsage(T0)).toEqual([]);
    await coord.addUsage(three.slice(0, 2), T0);
    expect(await coord.readCurrentUsage(T0)).toHaveLength(2);
  });

  it("tries again once when the holder it lost to expired and was removed in between", async () => {
    const inner = openDb();
    let reads = 0;
    const clock = { now: T0 };
    const flaky: Database = {
      maxBatchSize: inner.maxBatchSize,
      execute: (sql, params) => inner.execute(sql, params),
      batch: (statements) => inner.batch(statements),
      query: async (sql, params) => {
        if (sql.startsWith("SELECT")) {
          reads += 1;
          // The holder vanishes right after our lost write.
          await inner.execute("DELETE FROM channel_leases", []);
          return { rows: [], rowsWritten: 0 };
        }
        return inner.query(sql, params);
      },
    };
    const coord = new SqlCoordinator({ db: flaky, nowFn: () => clock.now });
    await coord.acquireLease({ channelId: "c", holderId: "a", ttlSeconds: 10 });
    expect((await coord.acquireLease({ channelId: "c", holderId: "b", ttlSeconds: 10 })).acquired).toBe(true);
    expect(reads).toBe(1);
    // Never finds a row and never wins: reports the lease as free rather than looping.
    reads = 0;
    const stuck = new SqlCoordinator({ db: { ...flaky, query: async () => ({ rows: [], rowsWritten: 0 }) }, nowFn: () => T0 });
    expect(await stuck.acquireLease({ channelId: "c", holderId: "x", ttlSeconds: 10 })).toEqual({ acquired: false, currentHolderId: null, expiresAtUtcMs: 0, epoch: 0 });
    await expect(stuck.checkAndIncrementRateLimit({ key: "k", maxRequests: 1, windowSeconds: 1 })).rejects.toThrow();
  });

  it("does not write when a call is refused", async () => {
    const { db, coord } = build();
    const req = { key: "k", maxRequests: 1, windowSeconds: 60 };
    await coord.checkAndIncrementRateLimit(req);
    const counting: Database = {
      maxBatchSize: db.maxBatchSize,
      execute: (sql, params) => db.execute(sql, params),
      batch: (statements) => db.batch(statements),
      query: async <TRow extends Record<string, unknown>>(sql: string, params?: readonly SqlParam[]) => {
        const r = await db.query<TRow>(sql, params);
        expect(r.rowsWritten).toBe(0);
        return r;
      },
    };
    const refused = await new SqlCoordinator({ db: counting, nowFn: () => T0 }).checkAndIncrementRateLimit(req);
    expect(refused).toEqual({ allowed: false, remaining: 0, resetAtUtcMs: T0 + 60_000 });
    expect((await db.query<{ count: number }>("SELECT count FROM rate_limits")).rows).toEqual([{ count: 1 }]);
  });
});
