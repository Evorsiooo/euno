import type { StorageTargetConfig } from "../platform/contracts";
import type { S3SigV4Config } from "../platform/adapters/cloudflare/sigV4";
import { ConfigError, type ConfigSource } from "./config";

/**
 * One S3-compatible storage target, as a deployer sets it (any provider that speaks the S3 API;
 * ADR 0002 and ADR 0003). Nothing here names a vendor.
 */
export interface S3TargetSettings {
  readonly config: StorageTargetConfig;
  readonly s3: S3SigV4Config;
}

const KEYS = [
  "S3_ENDPOINT_URL",
  "S3_REGION",
  "S3_BUCKET",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "S3_PUBLIC_BASE_URL",
] as const;

function read(source: ConfigSource, key: string): string | null {
  const value = source[key]?.trim();
  return value === undefined || value.length === 0 ? null : value;
}

/** A value that the all-or-none check has already shown to be set. */
function required(source: ConfigSource, key: (typeof KEYS)[number]): string {
  const value = read(source, key);
  if (value === null) {
    throw new ConfigError(`${key} is not set`);
  }
  return value;
}

function readHttpUrl(source: ConfigSource, key: (typeof KEYS)[number]): string {
  const value = required(source, key);
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new ConfigError(`${key} must be a web address`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ConfigError(`${key} must start with http:// or https://`);
  }
  return value;
}

function readSoftCap(source: ConfigSource): number {
  const value = read(source, "S3_SOFT_CAP_BYTES");
  if (value === null) {
    // No cap set: the admin has not asked for overflow routing, so this target takes everything.
    return Number.MAX_SAFE_INTEGER;
  }
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(parsed)) {
    throw new ConfigError("S3_SOFT_CAP_BYTES must be a whole number of bytes");
  }
  return parsed;
}

/**
 * Reads the S3 storage target, or `null` when none of its values is set (no uploads then).
 * A half-set target is a start error, like voice providers. Only one target can be set this
 * way today; several pooled targets are not read from settings yet.
 */
export function parseS3Target(source: ConfigSource): S3TargetSettings | null {
  const missing = KEYS.filter((key) => read(source, key) === null);
  if (missing.length === KEYS.length) {
    return null;
  }
  if (missing.length > 0) {
    throw new ConfigError(`Storage is partly set up; also set: ${missing.join(", ")}`);
  }
  const endpointUrl = readHttpUrl(source, "S3_ENDPOINT_URL");
  const publicBaseUrl = readHttpUrl(source, "S3_PUBLIC_BASE_URL");
  return {
    config: {
      targetId: read(source, "S3_TARGET_ID") ?? "primary",
      provider: "s3",
      publicBaseUrl,
      softCapBytes: readSoftCap(source),
      priority: 0,
      enabled: true,
    },
    s3: {
      endpointUrl,
      region: required(source, "S3_REGION"),
      bucketName: required(source, "S3_BUCKET"),
      accessKeyId: required(source, "S3_ACCESS_KEY_ID"),
      secretAccessKey: required(source, "S3_SECRET_ACCESS_KEY"),
    },
  };
}
