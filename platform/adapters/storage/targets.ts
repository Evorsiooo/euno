import type { AddedStorageTarget, Database, StorageTargetChange, StorageTargetId, StorageTargetStore } from "../../contracts";

type Row = {
  id: string;
  name: string;
  endpoint_url: string;
  region: string;
  bucket: string;
  public_base_url: string;
  access_key_id: string;
  secret_sealed: string;
  soft_cap_bytes: number;
  priority: number;
  enabled: number;
};

const COLUMNS: Readonly<Record<keyof StorageTargetChange, string>> = {
  name: "name",
  publicBaseUrl: "public_base_url",
  softCapBytes: "soft_cap_bytes",
  priority: "priority",
  enabled: "enabled",
  accessKeyId: "access_key_id",
  secretSealed: "secret_sealed",
};

const fromRow = (row: Row): AddedStorageTarget => ({
  id: row.id,
  name: row.name,
  endpointUrl: row.endpoint_url,
  region: row.region,
  bucket: row.bucket,
  publicBaseUrl: row.public_base_url,
  accessKeyId: row.access_key_id,
  secretSealed: row.secret_sealed,
  softCapBytes: Number(row.soft_cap_bytes),
  priority: Number(row.priority),
  enabled: Number(row.enabled) === 1,
});

export class SqlStorageTargetStore implements StorageTargetStore {
  constructor(private readonly db: Database) {}

  async list(): Promise<readonly AddedStorageTarget[]> {
    const result = await this.db.query<Row>("SELECT * FROM storage_targets ORDER BY created_at_utc_ms, id");
    return result.rows.map(fromRow);
  }

  async add(target: AddedStorageTarget, nowUtcMs: number): Promise<void> {
    await this.db.execute(
      "INSERT INTO storage_targets (id, name, endpoint_url, region, bucket, public_base_url, access_key_id, secret_sealed, soft_cap_bytes, priority, enabled, created_at_utc_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [target.id, target.name, target.endpointUrl, target.region, target.bucket, target.publicBaseUrl, target.accessKeyId, target.secretSealed, target.softCapBytes, target.priority, target.enabled ? 1 : 0, nowUtcMs],
    );
  }

  async change(id: StorageTargetId, change: StorageTargetChange): Promise<boolean> {
    const set = (Object.keys(COLUMNS) as (keyof StorageTargetChange)[]).flatMap((key) => {
      const value = change[key];
      return value === undefined ? [] : [{ column: COLUMNS[key], value: typeof value === "boolean" ? Number(value) : value }];
    });
    if (set.length === 0) return (await this.db.query("SELECT id FROM storage_targets WHERE id = ?", [id])).rows.length > 0;
    const result = await this.db.query(`UPDATE storage_targets SET ${set.map((entry) => `${entry.column} = ?`).join(", ")} WHERE id = ? RETURNING id`, [...set.map((entry) => entry.value), id]);
    return result.rows.length > 0;
  }

  async remove(id: StorageTargetId): Promise<"removed" | "in_use" | "not_found"> {
    // One statement, so an upload that starts at the same moment cannot slip in between a check and the delete.
    const result = await this.db.query(
      "DELETE FROM storage_targets WHERE id = ? AND NOT EXISTS (SELECT 1 FROM stored_objects WHERE target_id = ?) AND NOT EXISTS (SELECT 1 FROM pending_uploads WHERE target_id = ?) RETURNING id",
      [id, id, id],
    );
    if (result.rows.length > 0) return "removed";
    return (await this.db.query("SELECT id FROM storage_targets WHERE id = ?", [id])).rows.length > 0 ? "in_use" : "not_found";
  }
}
