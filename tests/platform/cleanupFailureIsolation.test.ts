import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ExpiredDataSweeper } from "../../platform/adapters/cleanup/ExpiredDataSweeper";
import { LocalDatabase } from "../../platform/adapters/local/LocalDatabase";
import { LocalObjectStorage } from "../../platform/adapters/local/LocalObjectStorage";
import type { StorageTargetConfig } from "../../platform/contracts";

const R2_TARGET: StorageTargetConfig = { targetId: "r2-primary", provider: "r2", publicBaseUrl: "https://cdn-r2.example.com/", softCapBytes: 100, priority: 1, enabled: true };

function applyBaselineMigrations(db: LocalDatabase): void {
  const dir = path.resolve("drizzle/migrations");
  for (const file of ["0000_married_madrox.sql", "0001_dapper_harry_osborn.sql", "0004_sql_coordinator_tables.sql"]) {
    const raw = fs.readFileSync(path.join(dir, file), "utf8");
    db.execRaw(raw.replaceAll("--> statement-breakpoint", ""));
  }
}

describe("ExpiredDataSweeper failure isolation", () => {
  it("still clears stale leases when an upload storage delete fails, then surfaces the failure", async () => {
    const db = new LocalDatabase();
    applyBaselineMigrations(db);
    const storage = new LocalObjectStorage({ targets: [R2_TARGET] });
    const now = 1_700_000_200_000;
    try {
      await db.execute(
        `INSERT INTO pending_uploads (id, target_id, object_key, expected_bytes, content_type, created_by_user_id, expires_at_utc_ms, created_at_utc_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ["pu-poison", "unknown-target", "orphans/x.opus", 2, "audio/ogg", "u1", now - 20_000, now - 25_000],
      );
      await db.execute(
        "INSERT INTO channel_leases (channel_id, holder_id, session_id, acquired_at_utc_ms, expires_at_utc_ms) VALUES (?, ?, ?, ?, ?)",
        ["stale", "dj-1", "s-1", now - 90_000, now - 60_000],
      );
      await expect(new ExpiredDataSweeper({ db, storage }).runSweep(now)).rejects.toThrow(AggregateError);
      const leases = (await db.query<{ channel_id: string }>("SELECT channel_id FROM channel_leases")).rows;
      expect(leases).toEqual([]);
    } finally {
      db.close();
    }
  });
});
