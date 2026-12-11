import type { Database, ResetCodeStore } from "../../contracts";

/** One-time recovery codes in the app's own database (`password_reset_codes` table, ADR 0004). */
export class SqlResetCodeStore implements ResetCodeStore {
  constructor(private readonly db: Database) {}

  async issue(userId: string, codeHash: string, expiresAtUtcMs: number): Promise<void> {
    // Replace, never add: an account has one live code, so rows cannot pile up.
    await this.db.execute(
      `INSERT INTO password_reset_codes (user_id, code_hash, expires_at_utc_ms) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET code_hash = excluded.code_hash, expires_at_utc_ms = excluded.expires_at_utc_ms`,
      [userId, codeHash, Math.trunc(expiresAtUtcMs)],
    );
  }

  async redeem(codeHash: string, nowUtcMs: number): Promise<string | null> {
    // An expired code is removed too, but never returned.
    const result = await this.db.query<{ readonly user_id: string; readonly expires_at_utc_ms: number }>(
      "DELETE FROM password_reset_codes WHERE code_hash = ? RETURNING user_id, expires_at_utc_ms",
      [codeHash],
    );
    const row = result.rows[0];
    return row !== undefined && row.expires_at_utc_ms > nowUtcMs ? row.user_id : null;
  }
}
