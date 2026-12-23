import type { Database } from "../../../platform/contracts";

export type Target = { readonly kind: "track" | "replay"; readonly id: string };
export type Counts = { readonly likes: number; readonly dislikes: number };

export const MIGRATIONS = [
  {
    tag: "reactions/0001_create",
    sql: `CREATE TABLE reactions_votes (
  target_kind TEXT NOT NULL CHECK (target_kind IN ('track', 'replay')),
  target_id TEXT NOT NULL,
  voter TEXT NOT NULL,
  sender TEXT NOT NULL,
  value INTEGER NOT NULL CHECK (value IN (-1, 1)),
  at_utc_ms INTEGER NOT NULL,
  PRIMARY KEY (target_kind, target_id, voter)
)
--> statement-breakpoint
CREATE INDEX reactions_votes_sender_idx ON reactions_votes (target_kind, target_id, sender)`,
  },
] as const;

/** Only what listeners can hear: a library song (not a jingle) or a published replay. */
const EXISTS = {
  // A jingle by its own mark, or by sitting in a playlist in Jingle Mode.
  track: "SELECT 1 FROM tracks t WHERE t.id = ? AND t.is_jingle = 0 AND NOT EXISTS (SELECT 1 FROM playlist_tracks j JOIN playlists p ON p.id = j.playlist_id WHERE j.track_id = t.id AND p.enabled = 1 AND p.jingle_mode = 1)",
  replay: "SELECT 1 FROM replays WHERE id = ? AND published = 1 AND ended_at_utc_ms IS NOT NULL",
} as const;

export interface Vote extends Target {
  /** A random id the browser keeps, so pressing again changes or takes back the same vote. */
  readonly voter: string;
  /** Today's hash of the visitor's address. */
  readonly sender: string;
  readonly value: 1 | -1;
}

/**
 * Saves one vote. False when nothing was written: there is no such track or replay, or this address already has
 * `perAddress` other votes on it. One statement, so two requests at once cannot both take the last place.
 */
export async function saveVote(db: Database, vote: Vote, perAddress: number, nowUtcMs: number): Promise<boolean> {
  const { rowsWritten } = await db.execute(
    `INSERT INTO reactions_votes (target_kind, target_id, voter, sender, value, at_utc_ms)
     SELECT ?, ?, ?, ?, ?, ?
     WHERE EXISTS (${EXISTS[vote.kind]})
       AND (SELECT COUNT(*) FROM reactions_votes WHERE target_kind = ? AND target_id = ? AND sender = ? AND voter <> ?) < ?
     ON CONFLICT (target_kind, target_id, voter) DO UPDATE SET value = excluded.value, sender = excluded.sender, at_utc_ms = excluded.at_utc_ms`,
    [vote.kind, vote.id, vote.voter, vote.sender, vote.value, nowUtcMs, vote.id, vote.kind, vote.id, vote.sender, vote.voter, perAddress],
  );
  return rowsWritten > 0;
}

export async function removeVote(db: Database, target: Target, voter: string): Promise<void> {
  await db.execute("DELETE FROM reactions_votes WHERE target_kind = ? AND target_id = ? AND voter = ?", [target.kind, target.id, voter]);
}

export async function countVotes(db: Database, target: Target): Promise<Counts> {
  const { rows } = await db.query<{ likes: number | null; dislikes: number | null }>(
    "SELECT SUM(value = 1) AS likes, SUM(value = -1) AS dislikes FROM reactions_votes WHERE target_kind = ? AND target_id = ?",
    [target.kind, target.id],
  );
  return { likes: rows[0]?.likes ?? 0, dislikes: rows[0]?.dislikes ?? 0 };
}

/** The counts of many tracks in one statement, however many are asked about. Tracks nobody voted on are absent. */
export async function trackScores(db: Database, trackIds: readonly string[]): Promise<ReadonlyMap<string, Counts>> {
  const { rows } = await db.query<{ id: string } & Counts>(
    `SELECT target_id AS id, SUM(value = 1) AS likes, SUM(value = -1) AS dislikes FROM reactions_votes
     WHERE target_kind = 'track' AND target_id IN (SELECT value FROM json_each(?)) GROUP BY target_id`,
    [JSON.stringify(trackIds)],
  );
  return new Map(rows.map(({ id, likes, dislikes }) => [id, { likes, dislikes }]));
}
