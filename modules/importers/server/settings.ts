import { defineGroup, int, rate } from "../../../platform/settings/fields";

/** Every number the admin may change. The values here are only where a new install starts. */
export const importersSettings = defineGroup("module-importers", "admin", {
  maxKeys: int(5, 1, 50),
  /** How stale a key's "last used" date may get, so a long import does not write on every request. */
  lastUsedUpdateMinutes: int(60, 1, 1_440),
  /** Requests to the upload service, from one address. */
  upload: rate(120, 60),
  staff: rate(60, 60),
});
