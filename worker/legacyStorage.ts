import { seal } from "../platform/adapters/storage";
import type { SettingsService } from "../platform/adapters/settings";
import type { Database } from "../platform/contracts";
import type { ConfigSource } from "./config";

/**
 * Before storage was set up on the website, one storage came from host settings. An install that still has those
 * values gets it copied into the Storage page once, under the id its files are recorded with, so they keep working.
 * The values can then be deleted from the host. Remove this once no install is older than that change.
 */
export interface LegacyStorage {
  /** `stored_objects.target_id` of the files already there. */
  readonly id: string;
  readonly endpointUrl: string;
  readonly region: string;
  readonly bucket: string;
  readonly publicUrl: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

const value = (source: ConfigSource, key: string): string => {
  const found: unknown = source[key];
  return typeof found === "string" ? found.trim() : "";
};

const isWebAddress = (address: string): boolean => URL.canParse(address) && /^https?:$/.test(new URL(address).protocol);

/** Says so when the host holds only some of the old values, or ones that are not web addresses: nothing is copied then. */
export function legacyLeftovers(source: ConfigSource, found: LegacyStorage | null, log: (detail: string) => void): void {
  const some = Object.keys(source).some((key) => /^(R2|S3)_/.test(key) && value(source, key) !== "");
  if (found === null && some) log("storage: the storage values on the host are incomplete or not valid, so they were not copied; add the storage on the Storage page");
}

function complete(found: LegacyStorage): LegacyStorage | null {
  const filled = Object.values(found).every((part) => part !== "");
  return filled && isWebAddress(found.endpointUrl) && isWebAddress(found.publicUrl) ? found : null;
}

/** The Cloudflare host's old `R2_*` values. `null` unless all five are set: with fewer, nothing could be uploaded. */
export function legacyR2Storage(source: ConfigSource): LegacyStorage | null {
  const account = value(source, "R2_ACCOUNT_ID");
  return complete({
    id: "r2-primary",
    endpointUrl: account === "" ? "" : `https://${account}.r2.cloudflarestorage.com`,
    region: "auto",
    bucket: value(source, "R2_BUCKET_NAME"),
    publicUrl: value(source, "R2_PUBLIC_URL"),
    accessKeyId: value(source, "R2_ACCESS_KEY_ID"),
    secretAccessKey: value(source, "R2_SECRET_ACCESS_KEY"),
  });
}

/** The Node host's old `S3_*` values. */
export function legacyS3Storage(source: ConfigSource): LegacyStorage | null {
  return complete({
    id: value(source, "S3_TARGET_ID") || "primary",
    endpointUrl: value(source, "S3_ENDPOINT_URL"),
    region: value(source, "S3_REGION"),
    bucket: value(source, "S3_BUCKET"),
    publicUrl: value(source, "S3_PUBLIC_BASE_URL"),
    accessKeyId: value(source, "S3_ACCESS_KEY_ID"),
    secretAccessKey: value(source, "S3_SECRET_ACCESS_KEY"),
  });
}

export interface LegacyImport {
  /** `null` when the host holds no old storage values. */
  readonly storage: LegacyStorage | null;
  readonly database: Database;
  readonly settings: SettingsService;
  /** The session secret, which seals the key. */
  readonly secret: string | null;
  readonly log: (detail: string) => void;
}

/**
 * Copies it once. The mark stays after the storage is removed on the website, so it does not come back. A failure is
 * only logged: the app must still start, and the next start tries again.
 */
export async function importLegacyStorage({ storage, database, settings, secret, log }: LegacyImport): Promise<void> {
  if (storage === null || secret === null) return;
  const mark = `storage.imported.${storage.id}`;
  try {
    if ((await database.query("SELECT key FROM app_settings WHERE key = ?", [mark])).rows.length > 0) return;
    // The switch, order and size cap that applied to it move with it. Files a host keeps itself then take no new ones.
    const before = await settings.get("storage");
    const now = Date.now();
    // In this order, so a start that is cut short leaves no mark and the next one finishes the job.
    await database.batch([
      {
        sql: "INSERT OR IGNORE INTO storage_targets (id, name, endpoint_url, region, bucket, public_base_url, access_key_id, secret_sealed, soft_cap_bytes, priority, enabled, created_at_utc_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        params: [storage.id, "Main storage", storage.endpointUrl, storage.region, storage.bucket, storage.publicUrl, storage.accessKeyId, await seal(secret, storage.secretAccessKey), before.primarySoftCapBytes, before.primaryPriority, before.primaryEnabled ? 1 : 0, now],
      },
    ]);
    await settings.save("storage", { ...before, primaryEnabled: false });
    await database.execute("INSERT OR IGNORE INTO app_settings (key, value_json, updated_at_utc_ms) VALUES (?, ?, ?)", [mark, "true", now]);
    log("storage: the storage from the host settings is now on the Storage page; those settings can be deleted");
  } catch (error) {
    log(`storage: copying the storage from the host settings failed: ${error instanceof Error ? error.message : "unknown_error"}`);
  }
}
