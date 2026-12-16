import type { AuditAction, AuditActorKind, AuditEntry, AuditLog, AuditQuery, Database, NewAuditEntry, SqlParam } from "../../contracts";

interface AuditRow extends Record<string, unknown> {
  readonly id: number;
  readonly at_utc_ms: number;
  readonly actor_id: string | null;
  readonly actor_name: string;
  readonly actor_kind: string;
  readonly action: string;
  readonly target: string | null;
}

function toEntry(row: AuditRow): AuditEntry {
  return {
    id: row.id,
    atUtcMs: row.at_utc_ms,
    actorId: row.actor_id,
    actorName: row.actor_name,
    actorKind: row.actor_kind as AuditActorKind,
    action: row.action as AuditAction,
    target: row.target,
  };
}

/** The audit log in the app's own database (`audit_log` table). */
export class SqlAuditLog implements AuditLog {
  constructor(private readonly db: Database) {}

  async record(entry: NewAuditEntry, retainAfterUtcMs: number): Promise<void> {
    // One batch: the new entry and the removal of entries past retention succeed or fail together.
    await this.db.batch([
      {
        sql: "INSERT INTO audit_log (at_utc_ms, actor_id, actor_name, actor_kind, action, target) VALUES (?, ?, ?, ?, ?, ?)",
        params: [Math.trunc(entry.atUtcMs), entry.actorId, entry.actorName, entry.actorKind, entry.action, entry.target],
      },
      { sql: "DELETE FROM audit_log WHERE at_utc_ms < ?", params: [Math.trunc(retainAfterUtcMs)] },
    ]);
  }

  async list(query: AuditQuery): Promise<readonly AuditEntry[]> {
    const where: string[] = [];
    const params: SqlParam[] = [];
    if (query.fromUtcMs !== undefined) {
      where.push("at_utc_ms >= ?");
      params.push(query.fromUtcMs);
    }
    if (query.toUtcMs !== undefined) {
      where.push("at_utc_ms < ?");
      params.push(query.toUtcMs);
    }
    if (query.actorName !== undefined) {
      where.push("actor_name = ?");
      params.push(query.actorName);
    }
    if (query.before !== undefined) {
      where.push("(at_utc_ms < ? OR (at_utc_ms = ? AND id < ?))");
      params.push(query.before.atUtcMs, query.before.atUtcMs, query.before.id);
    }
    const clause = where.length === 0 ? "" : `WHERE ${where.join(" AND ")}`;
    const result = await this.db.query<AuditRow>(
      `SELECT id, at_utc_ms, actor_id, actor_name, actor_kind, action, target FROM audit_log ${clause} ORDER BY at_utc_ms DESC, id DESC LIMIT ?`,
      [...params, Math.trunc(query.limit)],
    );
    return result.rows.map(toEntry);
  }
}
