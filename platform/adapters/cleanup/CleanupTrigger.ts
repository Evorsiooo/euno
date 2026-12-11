import type { Database } from "../../contracts";
import { SERVER_GROUP } from "../../settings";
import type { CleanupSweepResult } from "./ExpiredDataSweeper";
import type { CleanupSettings, CleanupSettingsStore } from "./settings";

/** The app_settings key that holds the time of the last claimed sweep. It is not an admin setting. */
const CLAIM_KEY = "cleanup.lastRun";
const DEFAULT_REFRESH_MS = SERVER_GROUP.defaults.cleanupRereadSeconds * 1_000;

export interface CleanupTriggerOptions {
  readonly db: Database;
  readonly settings: CleanupSettingsStore;
  /** Does one sweep with the current settings. Failure detail goes to `log`, never to visitors. */
  readonly sweep: (nowUtcMs: number, settings: CleanupSettings) => Promise<CleanupSweepResult>;
  readonly log: (detail: string) => void;
  /**
   * Longest an isolate goes without looking at the settings and the slot, in ms, so most requests
   * cost nothing. The admin setting `server.cleanupRereadSeconds`; read on every poke.
   */
  readonly refreshMs?: () => Promise<number>;
  readonly nowFn?: () => number;
}

/**
 * Lazy cleanup instead of cron (ADR 0003, decision 6). The app calls `poke()` on
 * some requests; `poke()` starts a sweep only when the admin's interval has passed
 * since the last one, anywhere in the app.
 *
 * "Last one" lives in the database, not in memory: a conditional write claims the
 * slot, so any number of isolates or processes racing here start one sweep per
 * interval. Memory only remembers when this isolate may look again, to skip the
 * database on most calls. `poke()` never throws and a failed sweep waits for the
 * next interval.
 */
export class CleanupTrigger {
  private readonly nowFn: () => number;
  private nextCheckAtMs = 0;
  private running = false;

  constructor(private readonly options: CleanupTriggerOptions) {
    this.nowFn = options.nowFn ?? Date.now;
  }

  /** Drops the remembered settings so a save takes effect on the next call. */
  invalidate(): void {
    this.nextCheckAtMs = 0;
  }

  /** Runs a sweep if one is due. Resolves when the check, and any sweep it started, is finished. */
  async poke(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      await this.runIfDue();
    } catch (err) {
      // Back off like a normal pass, so a failing database is not hit again by every request.
      this.nextCheckAtMs = Math.trunc(this.nowFn()) + (await this.refreshMs().catch(() => DEFAULT_REFRESH_MS));
      this.report(err);
    } finally {
      this.running = false;
    }
  }

  private refreshMs(): Promise<number> {
    return this.options.refreshMs?.() ?? Promise.resolve(DEFAULT_REFRESH_MS);
  }

  /** Logging must never make `poke()` reject. */
  private report(err: unknown): void {
    try {
      this.options.log(`cleanup failed: ${err instanceof Error ? err.message : String(err)}`);
    } catch {
      // The log sink itself failed; there is nowhere left to report to.
    }
  }

  private async runIfDue(): Promise<void> {
    const now = Math.trunc(this.nowFn());
    if (now < this.nextCheckAtMs) {
      return;
    }
    const settings = await this.options.settings.load();
    const refreshMs = await this.refreshMs();
    if (!settings.enabled) {
      this.nextCheckAtMs = now + refreshMs;
      return;
    }
    const claimed = await this.claim(now, settings.intervalSeconds * 1_000);
    // Another run holds this interval, so look again when it ends, but never sooner than the refresh time.
    this.nextCheckAtMs = now + Math.min(refreshMs, settings.intervalSeconds * 1_000);
    if (claimed) {
      await this.options.sweep(now, settings);
    }
  }

  /** True when this call took the slot. One atomic statement; no read-then-write gap. */
  private async claim(nowUtcMs: number, intervalMs: number): Promise<boolean> {
    const result = await this.options.db.execute(
      `INSERT INTO app_settings (key, value_json, updated_at_utc_ms) VALUES (?, '{}', ?)
       ON CONFLICT(key) DO UPDATE SET updated_at_utc_ms = excluded.updated_at_utc_ms
       WHERE app_settings.updated_at_utc_ms <= ?`,
      [CLAIM_KEY, nowUtcMs, nowUtcMs - intervalMs],
    );
    return result.rowsWritten > 0;
  }
}
