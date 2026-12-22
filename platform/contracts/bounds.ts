/**
 * Fixed safety bounds shared by the code that validates a value and the routes
 * that accept it, so each number has one source. They are invariants, not
 * tunable settings (the settings themselves are admin-configurable).
 */

/**
 * Largest number of statements one request may put in a single database batch.
 * It is kept at the batch size the D1 adapter already used (100); the current Cloudflare D1
 * limit was not re-checked for this change (UNKNOWN). A request this size fits one batch, so it stays atomic.
 */
export const SAFE_DATABASE_BATCH_SIZE = 100;

/** Allowed ranges for the admin cleanup settings. */
export const CLEANUP_SETTING_BOUNDS = {
  intervalSeconds: { min: 10, max: 2_592_000 },
  batchSize: { min: 1, max: 1_000 },
  maxBatchesPerRun: { min: 1, max: 1_000 },
  expiryGraceSeconds: { min: 0, max: 86_400 },
} as const;

/** Allowed ranges for the admin usage settings. */
export const USAGE_SETTING_BOUNDS = {
  cacheSeconds: { min: 0, max: 86_400 },
  flushIntervalSeconds: { min: 1, max: 86_400 },
  /** Largest soft or hard limit value. */
  limitValueMax: Number.MAX_SAFE_INTEGER,
} as const;

/** Usage settings before an admin has saved any. Limits themselves ship empty. */
export const DEFAULT_USAGE_SETTINGS = {
  limitsEnabled: true,
  protectionEnabled: true,
  cacheSeconds: 30,
  flushIntervalSeconds: 10,
} as const;
