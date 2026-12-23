import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createMediaHandler, DiskObjectStore, MEDIA_PATH } from "../../platform/adapters/disk";
import type { SettingsService } from "../../platform/adapters/settings";
import { SETTINGS_GROUPS } from "../../platform/settings";
import { ConfigError, type ConfigSource } from "../../worker/config";
import type { S3TargetSettings } from "../../worker/storageConfig";

/** The id files on this server's disk are recorded under (`stored_objects.target_id`). */
export const DISK_TARGET_ID = "local";

/** The settings that decide where this host keeps files. */
export interface NodePlacement {
  /** Where files on disk are, or would be. */
  readonly mediaDir: string;
  /** What file addresses start with: a path on the site's own address unless `PUBLIC_URL` is set. */
  readonly mediaBaseUrl: string;
}

/** The database file a `file:` address names, or `null` when it names none. */
export function databaseFile(url: string): string | null {
  if (!url.startsWith("file:")) return null;
  const [address = ""] = url.split("?");
  const file = address.startsWith("file://") ? fileURLToPath(address) : address.slice("file:".length);
  return file === "" || file === ":memory:" ? null : file;
}

const holdsFiles = (folder: string): boolean => existsSync(folder) && readdirSync(folder, { recursive: true, withFileTypes: true }).some((entry) => entry.isFile());

function readInstanceCount(source: ConfigSource): number {
  const value = source.INSTANCE_COUNT?.trim() || "1";
  if (!/^\d+$/.test(value) || Number(value) < 1) throw new ConfigError("INSTANCE_COUNT must be a whole number of at least 1");
  return Number(value);
}

function readPublicOrigin(source: ConfigSource): string {
  const value = source.PUBLIC_URL?.trim() ?? "";
  if (value === "") return "";
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url === null || !/^https?:$/.test(url.protocol) || url.href !== `${url.origin}/`) {
    throw new ConfigError("PUBLIC_URL must be the site's address alone, such as https://radio.example.com");
  }
  return url.origin;
}

/**
 * Reads where files go, and refuses a set of instances that would each keep their own data: a SQLite file and files
 * on disk belong to one process (ADR 0003). `INSTANCE_COUNT` is what the deployer declares; nothing counts them.
 */
export function readPlacement(source: ConfigSource, databaseUrl: string, s3: S3TargetSettings | null): NodePlacement {
  if (readInstanceCount(source) > 1) {
    if (databaseUrl.startsWith("file:")) {
      throw new ConfigError("INSTANCE_COUNT is above 1: a file: database cannot be shared; set DATABASE_URL to a libsql:, https: or wss: address");
    }
    if (s3 === null) {
      throw new ConfigError("INSTANCE_COUNT is above 1: files on this server's disk cannot be shared; set the S3_* storage settings");
    }
  }
  const database = databaseFile(databaseUrl);
  // Beside the database, so one volume holds everything.
  const mediaDir = path.resolve(source.MEDIA_DIR?.trim() || path.join(database === null ? "data" : path.dirname(database), "media"));
  // Files stored before the S3 settings stay readable from this disk only.
  if (readInstanceCount(source) > 1 && holdsFiles(path.join(mediaDir, "objects"))) {
    throw new ConfigError(`INSTANCE_COUNT is above 1: ${mediaDir} still holds files that only one instance can serve`);
  }
  return {
    mediaDir,
    mediaBaseUrl: `${readPublicOrigin(source)}${MEDIA_PATH}`,
  };
}

export interface NodeDiskOptions {
  readonly placement: NodePlacement;
  readonly s3: S3TargetSettings | null;
  readonly secret: string;
  readonly settings: SettingsService;
  readonly log: (detail: string) => void;
}

/**
 * Files on this server's disk: the storage set at install when no S3 storage is, and read-only once one is (so files
 * stored before stay reachable). `null` when S3 storage is set and nothing was ever stored here.
 */
export function createNodeDisk(options: NodeDiskOptions) {
  const { placement, s3, settings } = options;
  if (s3 !== null && !existsSync(path.join(placement.mediaDir, "objects"))) return null;
  if (s3?.config.targetId === DISK_TARGET_ID) throw new ConfigError(`S3_TARGET_ID cannot be ${DISK_TARGET_ID}: files on disk are recorded under it`);
  let store: DiskObjectStore;
  try {
    store = new DiskObjectStore({ root: placement.mediaDir, secret: options.secret, baseUrl: placement.mediaBaseUrl });
  } catch (error) {
    throw new ConfigError(`MEDIA_DIR cannot be written: ${error instanceof Error ? error.message : "unknown error"}`);
  }
  const handle = createMediaHandler({
    store,
    cacheSeconds: async () => (await settings.get("server")).localMediaCacheSeconds,
    preflightSeconds: async () => (await settings.get("http")).preflightMaxAgeSeconds,
    log: options.log,
  });
  const seed = SETTINGS_GROUPS.storage.defaults;
  return {
    binding: {
      config: {
        targetId: DISK_TARGET_ID,
        provider: "local" as const,
        publicBaseUrl: store.baseUrl,
        // Starting values: the admin's `storage` settings replace them while this is the storage set at install.
        softCapBytes: seed.primarySoftCapBytes,
        priority: seed.primaryPriority,
        enabled: s3 === null && seed.primaryEnabled,
      },
      backend: store,
      ...(s3 === null ? {} : { readOnly: true as const }),
    },
    handle,
    /** The storage check's upload: this server's own links are answered here, without going out over the network. */
    fetch: (url: string, init: RequestInit): Promise<Response> =>
      url.startsWith(`${store.baseUrl}/`) ? handle(new Request(new URL(url, "http://localhost"), init)) : fetch(url, { ...init, redirect: "manual" }),
  };
}
