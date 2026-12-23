/**
 * Listener counts without listeners: each playing device sends one signal per period, and only the number of signals
 * in each period is stored, split by rough region. There is no id, so nothing can be traced to a person, and a period
 * costs one row however many listen.
 */
import type { Database } from "../../../platform/contracts";
import type { AudiencePoint } from "../../serverTypes";

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** More regions than this do not fit a screen anyone reads; there are under 40 combinations in real use. */
const MAX_REGIONS = 40;

export const ANALYTICS_TABLES = `CREATE TABLE analytics_beats (
  channel_id TEXT NOT NULL,
  start_ms INTEGER NOT NULL,
  seconds INTEGER NOT NULL,
  area TEXT NOT NULL,
  offset_hours INTEGER NOT NULL,
  beats INTEGER NOT NULL,
  PRIMARY KEY (channel_id, start_ms, seconds, area, offset_hours)
)
--> statement-breakpoint
CREATE INDEX analytics_beats_start ON analytics_beats (start_ms)`;

export interface Beat {
  readonly channelId: string;
  readonly area: string;
  readonly offsetHours: number;
  readonly periodSeconds: number;
}

export interface AudienceReport {
  readonly peak: number;
  readonly peakAtUtcMs: number | null;
  readonly hours: number;
  readonly regions: readonly { readonly area: string; readonly offsetHours: number; readonly hours: number }[];
}

export async function recordBeat(db: Database, beat: Beat, nowMs: number, keepDays: number): Promise<void> {
  const period = beat.periodSeconds * 1_000;
  await db.batch([
    {
      sql: `INSERT INTO analytics_beats (channel_id, start_ms, seconds, area, offset_hours, beats) VALUES (?, ?, ?, ?, ?, 1)
            ON CONFLICT (channel_id, start_ms, seconds, area, offset_hours) DO UPDATE SET beats = beats + 1`,
      params: [beat.channelId, Math.floor(nowMs / period) * period, beat.periodSeconds, beat.area, beat.offsetHours],
    },
    { sql: "DELETE FROM analytics_beats WHERE start_ms < ?", params: [nowMs - keepDays * DAY_MS] },
  ]);
}

export async function points(db: Database, channelId: string, fromMs: number, toMs: number): Promise<readonly AudiencePoint[]> {
  const { rows } = await db.query<{ start_ms: number; seconds: number; listeners: number }>(
    `SELECT start_ms, seconds, SUM(beats) AS listeners FROM analytics_beats
     WHERE channel_id = ? AND start_ms >= ? AND start_ms < ? GROUP BY start_ms, seconds ORDER BY start_ms`,
    [channelId, fromMs, toMs],
  );
  return rows.map((row) => ({ startUtcMs: row.start_ms, seconds: row.seconds, listeners: row.listeners }));
}

export async function hourAndDay(db: Database, channelId: string, nowMs: number, days: number): Promise<{ readonly hourSeconds: number; readonly daySeconds: number }> {
  const from = nowMs - days * DAY_MS;
  const { rows } = await db.query<{ hour_seconds: number | null; day_seconds: number | null }>(
    `SELECT SUM(CASE WHEN (start_ms - ?) % ${DAY_MS} < ${HOUR_MS} THEN beats * seconds ELSE 0 END) AS hour_seconds,
            SUM(CASE WHEN start_ms >= ? THEN beats * seconds ELSE 0 END) AS day_seconds
     FROM analytics_beats WHERE channel_id = ? AND start_ms >= ? AND start_ms < ?`,
    [from, nowMs - DAY_MS, channelId, from, nowMs],
  );
  return { hourSeconds: rows[0]?.hour_seconds ?? 0, daySeconds: rows[0]?.day_seconds ?? 0 };
}

/** Signals in the period running now, plus the share of the one before that is still within one period of now. */
export async function listeningNow(db: Database, channelId: string, periodSeconds: number, nowMs: number): Promise<number> {
  const period = periodSeconds * 1_000;
  const current = Math.floor(nowMs / period) * period;
  const rows = await points(db, channelId, current - period, current + period);
  const total = (start: number): number => rows.filter((row) => row.startUtcMs === start && row.seconds === periodSeconds).reduce((sum, row) => sum + row.listeners, 0);
  return Math.round(total(current) + total(current - period) * (1 - (nowMs - current) / period));
}

/**
 * The sums are made by the database, so a long period costs the server little. It still reads every row of the period,
 * so a screen asks for it once, and keeps only "listening now" up to date.
 */
export async function report(db: Database, channelId: string, days: number, nowMs: number): Promise<AudienceReport> {
  const from = nowMs - days * DAY_MS;
  const [peak, regions] = await Promise.all([
    db.query<{ start_ms: number; listeners: number }>(
      `SELECT start_ms, SUM(beats) AS listeners FROM analytics_beats WHERE channel_id = ? AND start_ms >= ?
       GROUP BY start_ms, seconds ORDER BY listeners DESC, start_ms DESC LIMIT 1`,
      [channelId, from],
    ),
    db.query<{ area: string; offset_hours: number; seconds: number }>(
      `SELECT area, offset_hours, SUM(beats * seconds) AS seconds FROM analytics_beats WHERE channel_id = ? AND start_ms >= ?
       GROUP BY area, offset_hours ORDER BY seconds DESC, area, offset_hours`,
      [channelId, from],
    ),
  ]);
  return {
    peak: peak.rows[0]?.listeners ?? 0,
    peakAtUtcMs: peak.rows[0]?.start_ms ?? null,
    hours: regions.rows.reduce((sum, row) => sum + row.seconds, 0) / (HOUR_MS / 1_000),
    regions: regions.rows.slice(0, MAX_REGIONS).map((row) => ({ area: row.area, offsetHours: row.offset_hours, hours: row.seconds / (HOUR_MS / 1_000) })),
  };
}
