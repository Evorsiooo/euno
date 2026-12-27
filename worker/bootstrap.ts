import { SERVER_MODULES } from "../modules/server";
import type { ServerModule } from "../modules/serverTypes";
import type { Database } from "../platform/contracts";
import { MigrationError, applyMigrations, type Migration } from "../platform/db/migrator";
import { SecretStoreError, loadOrCreateSecret } from "../platform/db/generatedSecrets";
import type { AppConfig } from "./config";
import { moduleMigrations } from "./modules";

/** The database could not be prepared. Retried on the next request; detail goes to server logs only. */
export class BootstrapError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "BootstrapError";
  }
}

export interface BootstrapOptions {
  readonly database: Database;
  readonly config: AppConfig;
  readonly migrations: readonly Migration[];
  /** Their tables are made with the app's own. Default: every module in this version. */
  readonly modules?: readonly ServerModule[];
  readonly log: (detail: string) => void;
  readonly nowFn?: () => number;
}

/**
 * First-run work every host shares (ADR 0003, decision 4; ADR 0004, decision 4): bring the
 * schema up to date, then fill in the two secrets the owner did not set. Returns the config with
 * those secrets filled in. Safe to run on every start and from many instances at once.
 */
export async function prepareConfig(options: BootstrapOptions): Promise<AppConfig> {
  const { database, config, log } = options;
  try {
    await applyMigrations(database, [...options.migrations, ...moduleMigrations(options.modules ?? SERVER_MODULES)], {
      log,
      ...(options.nowFn === undefined ? {} : { nowFn: options.nowFn }),
    });
    // Read together: a cold start waits on each trip to the database.
    const [sessionSecret, ipHashSalt] = await Promise.all([
      config.session.secret ?? loadOrCreateSecret(database, "session", options.nowFn),
      config.ipHashSalt ?? loadOrCreateSecret(database, "ipHash", options.nowFn),
    ]);
    return { ...config, session: { ...config.session, secret: sessionSecret }, ipHashSalt };
  } catch (error) {
    if (error instanceof MigrationError || error instanceof SecretStoreError) {
      throw new BootstrapError(error.message, { cause: error });
    }
    throw new BootstrapError("Start-up database work failed", { cause: error });
  }
}
