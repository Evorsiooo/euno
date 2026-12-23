import type { Database } from "../../../platform/contracts";

export const COMPLIANCE_TABLES = `CREATE TABLE compliance_rights (
  track_id TEXT PRIMARY KEY,
  isrc TEXT NOT NULL,
  label TEXT NOT NULL
)`;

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
