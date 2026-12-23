import type { Database } from "../../../platform/contracts";

export const COMPLIANCE_TABLES = `CREATE TABLE compliance_rights (
  track_id TEXT PRIMARY KEY,
  isrc TEXT NOT NULL,
  label TEXT NOT NULL
)`;

export const CLAIMS_TABLES = `CREATE TABLE compliance_claims (
  id TEXT PRIMARY KEY,
  received_day TEXT NOT NULL,
  claimant TEXT NOT NULL,
  about TEXT NOT NULL,
  counter_day TEXT NOT NULL,
  closed INTEGER NOT NULL
)`;

export interface Claim {
  readonly id: string;
  /** Days as YYYY-MM-DD. `counterDay` is empty until a counter-notice arrives. */
  readonly receivedDay: string;
  readonly claimant: string;
  readonly about: string;
  readonly counterDay: string;
  readonly closed: boolean;
}

/** Open ones first, then newest. */
export async function claims(db: Database, limit: number): Promise<readonly Claim[]> {
  const { rows } = await db.query<{ id: string; received_day: string; claimant: string; about: string; counter_day: string; closed: number }>(
    "SELECT id, received_day, claimant, about, counter_day, closed FROM compliance_claims ORDER BY closed, received_day DESC, id LIMIT ?",
    [limit],
  );
  return rows.map((row) => ({ id: row.id, receivedDay: row.received_day, claimant: row.claimant, about: row.about, counterDay: row.counter_day, closed: row.closed !== 0 }));
}

export async function saveClaim(db: Database, claim: Claim): Promise<void> {
  await db.execute(
    `INSERT INTO compliance_claims (id, received_day, claimant, about, counter_day, closed) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET received_day = excluded.received_day, claimant = excluded.claimant, about = excluded.about,
       counter_day = excluded.counter_day, closed = excluded.closed`,
    [claim.id, claim.receivedDay, claim.claimant, claim.about, claim.counterDay, claim.closed ? 1 : 0],
  );
}

export interface Rights {
  readonly isrc: string;
  readonly label: string;
}

/** Below the number of values one query may bind. */
const CHUNK = 90;

export async function rightsOf(db: Database, ids: readonly string[]): Promise<ReadonlyMap<string, Rights>> {
  const found = new Map<string, Rights>();
  for (let from = 0; from < ids.length; from += CHUNK) {
    const part = ids.slice(from, from + CHUNK);
    const { rows } = await db.query<{ track_id: string; isrc: string; label: string }>(
      `SELECT track_id, isrc, label FROM compliance_rights WHERE track_id IN (${part.map(() => "?").join(", ")})`,
      part,
    );
    for (const row of rows) found.set(row.track_id, { isrc: row.isrc, label: row.label });
  }
  return found;
}

export async function saveRights(db: Database, trackId: string, rights: Rights): Promise<void> {
  await db.execute(
    "INSERT INTO compliance_rights (track_id, isrc, label) VALUES (?, ?, ?) ON CONFLICT (track_id) DO UPDATE SET isrc = excluded.isrc, label = excluded.label",
    [trackId, rights.isrc, rights.label],
  );
}
