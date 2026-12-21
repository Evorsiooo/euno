import fs from "node:fs";
import { ChannelCoordinator } from "../../platform/adapters/cloudflare/ChannelCoordinator";
import { SqlCoordinator } from "../../platform/adapters/coordinator";
import { LocalCoordinator } from "../../platform/adapters/local/LocalCoordinator";
import { LocalDatabase } from "../../platform/adapters/local/LocalDatabase";
import type { Coordinator, UsageIncrement, UsageReading } from "../../platform/contracts";
import { createFakeDoState } from "./fakeDoState";
import { migrationSql, openLibsql } from "./libsqlHelper";

/** The four coordinators, for suites that must hold for each. A suite using this mocks `cloudflare:workers` first. */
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

export const COORDINATOR_CASES: readonly { readonly name: string; readonly create: () => CoordinatorHarness }[] = [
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

