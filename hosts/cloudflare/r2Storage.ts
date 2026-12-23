import type { Database } from "../../platform/contracts";
import type { SettingsService } from "../../platform/adapters/settings";
import { MultiBucketObjectStorage, type S3SigV4Config } from "../../platform/adapters/cloudflare";
import { createTargetUsedBytes } from "../../platform/adapters/storage";
import { addedStorageTargets } from "../../worker/addedStorage";
import { SETTINGS_GROUPS } from "../../platform/settings";
import { ConfigError, type ConfigSource } from "../../worker/config";

/** The id the main R2 bucket goes by in the database (`stored_objects.target_id`). */
export const R2_PRIMARY_TARGET_ID = "r2-primary";

export interface R2Config {
  /** Where listeners fetch files: a custom domain on the bucket, or its `r2.dev` address. */
  readonly publicUrl: string;
  /**
   * The bucket's S3 access, needed only to mint upload links (an R2 binding cannot sign them).
   * Null: reading, checking and deleting still work through the binding, uploads do not.
   */
  readonly s3: S3SigV4Config | null;
}

const S3_KEYS = ["R2_ACCOUNT_ID", "R2_BUCKET_NAME", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"] as const;

function read(source: ConfigSource, key: string): string | null {
  const value = source[key]?.trim();
  return value === undefined || value.length === 0 ? null : value;
}

/**
 * Reads the R2 values. `R2_PUBLIC_URL` switches storage on; the four S3 values are all or none
 * (they turn uploads on). Nothing set means storage stays off and the app still runs.
 */
export function parseR2Config(source: ConfigSource): R2Config | null {
  const publicUrl = read(source, "R2_PUBLIC_URL");
  const missingS3 = S3_KEYS.filter((key) => read(source, key) === null);
  if (publicUrl === null) {
    if (missingS3.length < S3_KEYS.length) {
      throw new ConfigError("R2 storage is partly set up; also set: R2_PUBLIC_URL");
    }
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(publicUrl);
  } catch {
    throw new ConfigError("R2_PUBLIC_URL must be a web address");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ConfigError("R2_PUBLIC_URL must start with https:// or http://");
  }
  if (missingS3.length === S3_KEYS.length) {
    return { publicUrl, s3: null };
  }
  if (missingS3.length > 0) {
    throw new ConfigError(`R2 uploads are partly set up; also set: ${missingS3.join(", ")}`);
  }
  const value = (key: (typeof S3_KEYS)[number]): string => read(source, key) ?? "";
  return {
    publicUrl,
    s3: {
      endpointUrl: `https://${value("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`,
      region: "auto",
      bucketName: value("R2_BUCKET_NAME"),
      accessKeyId: value("R2_ACCESS_KEY_ID"),
      secretAccessKey: value("R2_SECRET_ACCESS_KEY"),
    },
  };
}

export interface R2StorageOptions {
  readonly bucket: R2Bucket;
  /** `null` when the main bucket is not set up. */
  readonly config: R2Config | null;
  /** The session secret, which opens the keys of the storages the admin added. */
  readonly secret: string | null;
  readonly database: Database;
  readonly settings: SettingsService;
  /** The admin's usage limit on stored bytes (`storageLimitGate`). */
  readonly mayTake?: (targetId: string, incomingBytes: number) => Promise<boolean>;
}

/**
 * The main R2 bucket as the app's `ObjectStorage`. Its on/off switch, order and size cap are the
 * admin's `storage` settings, read on each upload decision. The cap and order only matter once
 * a second bucket exists.
 */
export function createR2Storage(options: R2StorageOptions): MultiBucketObjectStorage {
  const seed = SETTINGS_GROUPS.storage.defaults;
  const { config } = options;
  return new MultiBucketObjectStorage({
    targets:
      config === null
        ? []
        : [
            {
              config: {
                targetId: R2_PRIMARY_TARGET_ID,
                provider: "r2",
                publicBaseUrl: config.publicUrl,
                softCapBytes: seed.primarySoftCapBytes,
                priority: seed.primaryPriority,
                enabled: seed.primaryEnabled,
              },
              bucket: options.bucket,
              ...(config.s3 === null ? {} : { s3: config.s3 }),
            },
          ],
    ...(options.mayTake === undefined ? {} : { mayTake: options.mayTake }),
    addedTargets: addedStorageTargets(options.database, options.secret),
    getTargetUsedBytes: createTargetUsedBytes(options.database),
    timeoutMsFn: async () => (await options.settings.get("server")).storageRequestTimeoutMs,
    tuningFn: async () => {
      const storage = await options.settings.get("storage");
      return {
        [R2_PRIMARY_TARGET_ID]: {
          enabled: storage.primaryEnabled,
          priority: storage.primaryPriority,
          softCapBytes: storage.primarySoftCapBytes,
        },
      };
    },
  });
}
