import type { Database } from "../../contracts";

/** One provider room a co-host was let into, with the provider's own id for them where it gives one. */
export interface CohostRoom {
  readonly providerId: string;
  readonly roomRef: string;
  readonly memberId: string | null;
}

export interface StudioCohost {
  readonly userId: string;
  /** The account's name, or null when it has no account here (signed in from outside). */
  readonly username: string | null;
}

/** Who is co-hosting (`studio_cohosts`). */
export class SqlStudioCohostStore {
  constructor(private readonly db: Database) {}

  /**
   * Notes that this DJ is in the show, unless they were removed from it or it already has `max` others. One statement,
   * so two cannot pass the cap together. False when refused.
   */
  async enter(at: { channelId: string; userId: string; leaseEpoch: number; nowUtcMs: number; goneBeforeUtcMs: number }, max: number): Promise<boolean> {
    const { channelId, userId, leaseEpoch, nowUtcMs, goneBeforeUtcMs } = at;
    const result = await this.db.execute(
      `INSERT INTO studio_cohosts (channel_id, user_id, lease_epoch, seen_at_utc_ms, removed)
       SELECT ?, ?, ?, ?, 0 WHERE (SELECT COUNT(*) FROM studio_cohosts
         WHERE channel_id = ? AND lease_epoch = ? AND user_id <> ? AND removed = 0 AND seen_at_utc_ms >= ?) < ?
       ON CONFLICT (channel_id, user_id) DO UPDATE SET
         lease_epoch = excluded.lease_epoch, seen_at_utc_ms = excluded.seen_at_utc_ms, removed = 0
       WHERE studio_cohosts.removed = 0 OR studio_cohosts.lease_epoch <> excluded.lease_epoch`,
      [channelId, userId, leaseEpoch, nowUtcMs, channelId, leaseEpoch, userId, goneBeforeUtcMs, max],
    );
    return result.rowsWritten > 0;
  }

  /**
   * A sign of life from a co-host. False when they are not (or no longer) in this show. One who was quiet since before
   * `goneBeforeUtcMs` has given up their place and has to join again, which checks the cap.
   */
  async seen(channelId: string, userId: string, leaseEpoch: number, nowUtcMs: number, goneBeforeUtcMs: number): Promise<boolean> {
    const result = await this.db.execute(
      "UPDATE studio_cohosts SET seen_at_utc_ms = ? WHERE channel_id = ? AND user_id = ? AND lease_epoch = ? AND removed = 0 AND seen_at_utc_ms >= ?",
      [nowUtcMs, channelId, userId, leaseEpoch, goneBeforeUtcMs],
    );
    return result.rowsWritten > 0;
  }

  async list(channelId: string, leaseEpoch: number, goneBeforeUtcMs: number): Promise<readonly StudioCohost[]> {
    const result = await this.db.query<{ user_id: string; username: string | null } & Record<string, unknown>>(
      `SELECT c.user_id, u.username FROM studio_cohosts c LEFT JOIN users u ON u.id = c.user_id
       WHERE c.channel_id = ? AND c.lease_epoch = ? AND c.removed = 0 AND c.seen_at_utc_ms >= ? ORDER BY c.user_id`,
      [channelId, leaseEpoch, goneBeforeUtcMs],
    );
    return result.rows.map((row) => ({ userId: row.user_id, username: row.username }));
  }

  /** Takes them out of this show and keeps them out of it. */
  async remove(channelId: string, userId: string, leaseEpoch: number): Promise<void> {
    await this.db.execute("UPDATE studio_cohosts SET removed = 1 WHERE channel_id = ? AND user_id = ? AND lease_epoch = ?", [channelId, userId, leaseEpoch]);
  }

  /** Where a co-host has been let in. */
  async rooms(channelId: string, userId: string, leaseEpoch: number): Promise<readonly CohostRoom[]> {
    const result = await this.db.query<{ voice_rooms: string | null } & Record<string, unknown>>(
      "SELECT voice_rooms FROM studio_cohosts WHERE channel_id = ? AND user_id = ? AND lease_epoch = ?",
      [channelId, userId, leaseEpoch],
    );
    const stored = result.rows[0]?.voice_rooms;
    return stored === null || stored === undefined ? [] : (JSON.parse(stored) as CohostRoom[]);
  }

  /** Keeps the room of a join just given. False when they were removed in the meantime. */
  async noteRoom(channelId: string, userId: string, leaseEpoch: number, room: CohostRoom): Promise<boolean> {
    const others = (await this.rooms(channelId, userId, leaseEpoch)).filter((old) => old.providerId !== room.providerId);
    const result = await this.db.execute("UPDATE studio_cohosts SET voice_rooms = ? WHERE channel_id = ? AND user_id = ? AND lease_epoch = ? AND removed = 0", [
      JSON.stringify([...others, room]),
      channelId,
      userId,
      leaseEpoch,
    ]);
    return result.rowsWritten > 0;
  }

  /** The co-host left by themselves and may come back. */
  async leave(channelId: string, userId: string): Promise<void> {
    await this.db.execute("DELETE FROM studio_cohosts WHERE channel_id = ? AND user_id = ? AND removed = 0", [channelId, userId]);
  }
}
