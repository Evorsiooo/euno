import type { ObjectBackend, StorageTargetConfig } from "../../contracts";
import { validateS3Config, type S3SigV4Config } from "./sigV4";

/** A `StorageTargetConfig` with what reaches it: an S3 SigV4 config, or a backend the host keeps itself. */
export interface StorageTargetBinding {
  readonly config: StorageTargetConfig;
  readonly s3?: S3SigV4Config;
  /** Takes the place of `s3`: its `publicBaseUrl` may be a path on the app's own address. */
  readonly backend?: ObjectBackend;
  /** Its files are still read and deleted, but it is not listed and takes no new ones. */
  readonly readOnly?: true;
}

/** Throws on a target that could never work. */
export function validateTargetBinding(binding: StorageTargetBinding): void {
  const { config, s3, backend } = binding;
  if (config.targetId.trim().length === 0) {
    throw new Error("StorageTargetConfig.targetId must be non-empty");
  }
  if (!Number.isFinite(config.softCapBytes) || config.softCapBytes < 0) {
    throw new RangeError(`softCapBytes for "${config.targetId}" must be non-negative`);
  }
  if (!Number.isFinite(config.priority)) {
    throw new RangeError(`priority for "${config.targetId}" must be finite`);
  }
  if (backend !== undefined) return;
  const publicUrl = new URL(config.publicBaseUrl);
  if (publicUrl.protocol !== "https:" && publicUrl.protocol !== "http:") {
    throw new Error(`publicBaseUrl for "${config.targetId}" must use http or https`);
  }
  if (s3 === undefined) {
    throw new Error(`Storage target "${config.targetId}" requires an s3 config`);
  }
  validateS3Config(s3);
}
