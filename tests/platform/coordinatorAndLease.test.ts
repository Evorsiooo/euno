import fs from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  DurableObject: class DurableObject<TEnv = unknown> {
    protected readonly ctx: DurableObjectState;
    protected readonly env: TEnv;
    constructor(ctx: DurableObjectState, env: TEnv) {
      this.ctx = ctx;
      this.env = env;
    }
  },
}));

import { ChannelCoordinator } from "../../platform/adapters/cloudflare/ChannelCoordinator";
import { CloudflareCoordinator } from "../../platform/adapters/cloudflare/CloudflareCoordinator";
import { SqlCoordinator } from "../../platform/adapters/coordinator";
import { LocalCoordinator } from "../../platform/adapters/local/LocalCoordinator";
import { LocalDatabase } from "../../platform/adapters/local/LocalDatabase";
import { createFakeDoState } from "./fakeDoState";
import { migrationSql, openLibsql } from "./libsqlHelper";
import type { Coordinator, UsageIncrement, UsageReading } from "../../platform/contracts";

interface CoordinatorHarness {
  readonly coord: Coordinator;
  readonly addUsage: (increments: readonly UsageIncrement[], nowUtcMs: number) => Promise<void>;
  readonly readCurrentUsage: (nowUtcMs: number) => Promise<readonly UsageReading[]>;
  /** Rate-limit buckets whose window has not ended yet (a finished one may or may not still be stored). */
  readonly getRateLimitCount: (nowUtcMs: number) => Promise<number>;
  readonly cleanup: () => void;
  /** Set when the harness needs async set-up (schema) before the first call. */
  readonly ready?: Promise<unknown>;
}

const COORDINATOR_CASES: readonly { readonly name: string; readonly create: () => CoordinatorHarness }[] = [
  {
    name: "LocalCoordinator",
    create: () => {
      const local = new LocalCoordinator();
      return {
        coord: local,
        addUsage: (inc, now) => local.addUsage(inc, now),
        readCurrentUsage: (now) => local.readCurrentUsage(now),
        getRateLimitCount: () => Promise.resolve(local.getRateLimitBucketCount()),
        cleanup: () => {},
      };
    },
  },
  {
    name: "ChannelCoordinator (DO SQLite)",
    create: () => {
      const { state, db } = createFakeDoState();
      const channelDo = new ChannelCoordinator(state, {} as Env);
      return {
        coord: channelDo,
        addUsage: (inc, now) => channelDo.addUsage(inc, now),
        readCurrentUsage: (now) => channelDo.readCurrentUsage(now),
        getRateLimitCount: () =>
          Promise.resolve(Number((db.prepare("SELECT COUNT(*) AS cnt FROM rate_limits").get() as { cnt: number }).cnt)),
        cleanup: () => db.close(),
      };
    },
  },
  {
    name: "SqlCoordinator (local SQLite)",
    create: () => {
      const db = new LocalDatabase();
      for (const file of ["0000_married_madrox.sql", "0001_dapper_harry_osborn.sql", "0004_sql_coordinator_tables.sql", "0013_studio_sessions_and_lease_epoch.sql"]) {
        db.execRaw(fs.readFileSync(`drizzle/migrations/${file}`, "utf8").replaceAll("--> statement-breakpoint", ""));
      }
      const sql = new SqlCoordinator({ db });
      return {
        coord: sql,
        addUsage: (inc, now) => sql.addUsage(inc, now),
        readCurrentUsage: (now) => sql.readCurrentUsage(now),
        getRateLimitCount: async (now) =>
          Number((await db.query<{ n: number }>("SELECT COUNT(*) AS n FROM rate_limits WHERE reset_at_utc_ms > ?", [now])).rows[0]?.n),
        cleanup: () => db.close(),
      };
    },
  },
  {
    name: "SqlCoordinator (real libSQL engine, local file)",
    create: () => {
      const opened = openLibsql(
        undefined,
        migrationSql(["0000_married_madrox.sql", "0001_dapper_harry_osborn.sql", "0004_sql_coordinator_tables.sql", "0013_studio_sessions_and_lease_epoch.sql"]),
      );
      const sql = new SqlCoordinator({ db: opened.db });
      return {
        coord: sql,
        ready: opened.ready,
        addUsage: (inc, now) => sql.addUsage(inc, now),
        readCurrentUsage: (now) => sql.readCurrentUsage(now),
        getRateLimitCount: async (now) =>
          Number((await opened.db.query<{ n: number }>("SELECT COUNT(*) AS n FROM rate_limits WHERE reset_at_utc_ms > ?", [now])).rows[0]?.n),
        cleanup: opened.cleanup,
      };
    },
  },
];

describe("platform coordinator, lease, rate-limit, and usage counters", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe.each(COORDINATOR_CASES)("$name", ({ create }) => {
    it("allows exactly one winner in a concurrent acquireLease race", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(1_700_000_000_000);
      const harness = create();
      await harness.ready;
      try {
        const [resA, resB] = await Promise.all([
          harness.coord.acquireLease({ channelId: "ch-1", holderId: "dj-a", ttlSeconds: 30 }),
          harness.coord.acquireLease({ channelId: "ch-1", holderId: "dj-b", ttlSeconds: 30 }),
        ]);
        const winners = [resA, resB].filter((r) => r.acquired);
        const losers = [resA, resB].filter((r) => !r.acquired);
        expect(winners).toHaveLength(1);
        expect(losers).toEqual([
          { acquired: false, currentHolderId: winners[0]?.currentHolderId, expiresAtUtcMs: 1_700_000_030_000, epoch: 1_700_000_000_000 },
        ]);
      } finally {
        harness.cleanup();
      }
    });

    it("keeps the lease epoch while held and gives every takeover a larger one, even within one millisecond", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(1_700_000_000_000);
      const harness = create();
      await harness.ready;
      try {
        const lease = (holderId: string) => harness.coord.acquireLease({ channelId: "c", holderId, ttlSeconds: 10 });
        const first = (await lease("a")).epoch;
        expect((await lease("a")).epoch).toBe(first);
        expect(await harness.coord.getLease("c")).toMatchObject({ holderId: "a", epoch: first });
        await harness.coord.releaseLease("c", "a");
        expect(await harness.coord.getLease("c")).toBeNull();
        const second = (await lease("a")).epoch;
        expect(second).toBeGreaterThan(first);
        await harness.coord.forceReleaseLease("c");
        const third = (await lease("b")).epoch;
        expect(third).toBeGreaterThan(second);
        vi.setSystemTime(1_700_000_010_000);
        expect(await harness.coord.getLease("c")).toBeNull();
        expect((await lease("a")).epoch).toBeGreaterThan(third);
      } finally {
        harness.cleanup();
      }
    });

    it("handles same-holder renewLease, expired-TTL takeover, and wrong-holder release rejection", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(1_700_000_000_000);
      const harness = create();
      await harness.ready;
      try {
        expect(await harness.coord.acquireLease({ channelId: "ch-main", holderId: "dj-1", ttlSeconds: 10 })).toEqual({
          acquired: true,
          currentHolderId: "dj-1",
          expiresAtUtcMs: 1_700_000_010_000,
          epoch: 1_700_000_000_000,
        });

        vi.setSystemTime(1_700_000_005_000);
        expect(await harness.coord.renewLease({ channelId: "ch-main", holderId: "dj-1", ttlSeconds: 20 })).toEqual({
          acquired: true,
          currentHolderId: "dj-1",
          expiresAtUtcMs: 1_700_000_025_000,
          epoch: 1_700_000_000_000,
        });

        expect(await harness.coord.renewLease({ channelId: "ch-main", holderId: "dj-2", ttlSeconds: 20 })).toEqual({
          acquired: false,
          currentHolderId: "dj-1",
          expiresAtUtcMs: 1_700_000_025_000,
          epoch: 1_700_000_000_000,
        });
        expect(await harness.coord.releaseLease("ch-main", "dj-2")).toBe(false);

        expect(await harness.coord.releaseLease("ch-main", "dj-1")).toBe(true);
        expect(await harness.coord.releaseLease("ch-main", "dj-1")).toBe(false);
        expect(await harness.coord.renewLease({ channelId: "ch-main", holderId: "dj-1", ttlSeconds: 10 })).toEqual({
          acquired: false,
          currentHolderId: null,
          expiresAtUtcMs: 0,
          epoch: 0,
        });

        // Expired renew, expired release, and expired-TTL takeover
        await harness.coord.acquireLease({ channelId: "ch-main", holderId: "dj-1", ttlSeconds: 5 });
        vi.setSystemTime(1_700_000_030_000);
        expect(await harness.coord.renewLease({ channelId: "ch-main", holderId: "dj-1", ttlSeconds: 5 })).toEqual({
          acquired: false,
          currentHolderId: null,
          expiresAtUtcMs: 0,
          epoch: 0,
        });
        await harness.coord.acquireLease({ channelId: "ch-main", holderId: "dj-1", ttlSeconds: 5 });
        vi.setSystemTime(1_700_000_035_000);
        expect(await harness.coord.releaseLease("ch-main", "dj-1")).toBe(false);

        await harness.coord.acquireLease({ channelId: "ch-main", holderId: "dj-1", ttlSeconds: 5 });
        vi.setSystemTime(1_700_000_040_000);
        expect(await harness.coord.acquireLease({ channelId: "ch-main", holderId: "dj-2", ttlSeconds: 15 })).toEqual({
          acquired: true,
          currentHolderId: "dj-2",
          expiresAtUtcMs: 1_700_000_055_000,
          epoch: 1_700_000_040_000,
        });
        expect(await harness.coord.forceReleaseLease("ch-missing")).toBe(false);
        expect(await harness.coord.forceReleaseLease("ch-main")).toBe(true);
        expect(await harness.coord.forceReleaseLease("ch-main")).toBe(false);
        expect((await harness.coord.acquireLease({ channelId: "ch-main", holderId: "dj-3", ttlSeconds: 15 })).acquired).toBe(true);
      } finally {
        harness.cleanup();
      }
    });

    it("enforces fixed-window rate-limit exhaustion, validates inputs, and prunes expired buckets", async () => {
      vi.useFakeTimers();
      const t0 = 1_700_000_000_000;
      vi.setSystemTime(t0);
      const harness = create();
      await harness.ready;
      try {
        const req = { key: "route:/api/ping:actor:u1", maxRequests: 2, windowSeconds: 60 };
        expect(await harness.coord.checkAndIncrementRateLimit(req)).toEqual({ allowed: true, remaining: 1, resetAtUtcMs: t0 + 60_000 });
        expect(await harness.coord.checkAndIncrementRateLimit(req)).toEqual({ allowed: true, remaining: 0, resetAtUtcMs: t0 + 60_000 });
        expect(await harness.coord.checkAndIncrementRateLimit(req)).toEqual({ allowed: false, remaining: 0, resetAtUtcMs: t0 + 60_000 });
        await harness.coord.checkAndIncrementRateLimit({ key: "stale-bucket", maxRequests: 3, windowSeconds: 10 });
        expect(await harness.getRateLimitCount(Date.now())).toBe(2);

        vi.setSystemTime(t0 + 60_000);
        expect(await harness.coord.checkAndIncrementRateLimit(req)).toEqual({ allowed: true, remaining: 1, resetAtUtcMs: t0 + 120_000 });
        expect(await harness.getRateLimitCount(Date.now())).toBe(1);

        for (const bad of [
          { key: "   ", maxRequests: 1, windowSeconds: 10 },
          { key: "k", maxRequests: 0, windowSeconds: 10 },
          { key: "k", maxRequests: Number.NaN, windowSeconds: 10 },
          { key: "k", maxRequests: 1.5, windowSeconds: 10 },
          { key: "k", maxRequests: 1, windowSeconds: 0 },
          { key: "k", maxRequests: 1, windowSeconds: -5 },
          { key: "k", maxRequests: 1, windowSeconds: Number.NaN },
        ]) {
          await expect(harness.coord.checkAndIncrementRateLimit(bad)).rejects.toThrow(RangeError);
        }
      } finally {
        harness.cleanup();
      }
    });

    it("counts usage per provider across UTC day and month windows and rejects invalid increments", async () => {
      const harness = create();
      await harness.ready;
      try {
        const day1 = Date.UTC(2026, 2, 15, 23, 59, 0);
        const day2 = Date.UTC(2026, 2, 16, 0, 1, 0);
        const nextMonth = Date.UTC(2026, 3, 1, 0, 0, 0);
        const reads = { metric: "db.rows_read", provider: "db-a", window: "day" } as const;
        const egress = { metric: "voice.egress_bytes", provider: "voice-a", window: "month" } as const;
        const byKey = (rows: readonly UsageReading[]) =>
          Object.fromEntries(rows.map((r) => [`${r.provider}/${r.metric}`, r.used]));

        await harness.addUsage([{ ...reads, amount: 120 }, { ...egress, amount: 500 }], day1);
        await harness.addUsage([{ ...reads, amount: 30 }, { ...reads, provider: "db-b", amount: 7 }], day1);
        expect(byKey(await harness.readCurrentUsage(day1))).toEqual({
          "db-a/db.rows_read": 150,
          "db-b/db.rows_read": 7,
          "voice-a/voice.egress_bytes": 500,
        });
        expect(byKey(await harness.readCurrentUsage(day2))).toEqual({ "voice-a/voice.egress_bytes": 500 });
        expect(await harness.readCurrentUsage(nextMonth)).toEqual([]);

        await expect(harness.addUsage([{ ...reads, amount: -1 }], day1)).rejects.toThrow(RangeError);
        await expect(harness.addUsage([{ ...reads, amount: 1.5 }], day1)).rejects.toThrow(RangeError);
        await expect(harness.addUsage([{ ...reads, amount: Number.NaN }], day1)).rejects.toThrow(RangeError);
        // A bad increment in a batch writes nothing, not even the valid ones before it.
        await expect(harness.addUsage([{ ...egress, amount: 9 }, { ...reads, amount: -1 }], day1)).rejects.toThrow(RangeError);
        expect(byKey(await harness.readCurrentUsage(day1))["voice-a/voice.egress_bytes"]).toBe(500);
        await expect(harness.coord.acquireLease({ channelId: " ", holderId: "dj", ttlSeconds: 10 })).rejects.toThrow();
        await expect(harness.coord.acquireLease({ channelId: "ch", holderId: "dj", ttlSeconds: 0 })).rejects.toThrow(RangeError);
        await expect(harness.coord.releaseLease("", "dj")).rejects.toThrow();
      } finally {
        harness.cleanup();
      }
    });
  });

  it("wires ChannelCoordinator healthCheck and CloudflareCoordinator namespace routing cleanly", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 4, 1, 12, 0, 0));
    const instances = new Map<string, { coordinator: ChannelCoordinator; db: DatabaseSync }>();
    const namespace = {
      getByName(name: string) {
        let entry = instances.get(name);
        if (!entry) {
          const { state, db } = createFakeDoState();
          entry = { coordinator: new ChannelCoordinator(state, {} as Env), db };
          instances.set(name, entry);
        }
        return entry.coordinator as unknown as DurableObjectStub<ChannelCoordinator>;
      },
    } as unknown as DurableObjectNamespace<ChannelCoordinator>;

    try {
      const cfCoord = new CloudflareCoordinator({ namespace });
      const lease = await cfCoord.acquireLease({ channelId: "radio-1", holderId: "dj-live", ttlSeconds: 60 });
      expect(lease.acquired).toBe(true);
      await cfCoord.addUsage([{ metric: "http.requests", provider: "host-a", window: "day", amount: 86_000 }], Date.now());
      expect(await cfCoord.readCurrentUsage(Date.now())).toEqual([
        { metric: "http.requests", provider: "host-a", window: "day", used: 86_000 },
      ]);
      expect(instances.has("channel:radio-1")).toBe(true);
      expect(await instances.get("channel:radio-1")?.coordinator.healthCheck()).toEqual({
        ok: true,
        storageEngine: "sqlite",
      });
      expect(instances.has("global-rate-limit")).toBe(true);
    } finally {
      for (const entry of instances.values()) entry.db.close();
    }
  });
});
