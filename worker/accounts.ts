import { logError } from "./http/log";
import {
  AccountService,
  SqlResetCodeStore,
  SqlUserStore,
  type AccountPolicy,
  type WebCryptoAuthProvider,
} from "../platform/adapters/auth";
import { SETTINGS_GROUPS } from "../platform/settings";
import type { AppServices } from "./app";
import type { AppConfig } from "./config";
import type { AccountRuntime } from "./routes";

/**
 * Builds sign-in, first-admin setup, recovery codes and the account re-check on the app's own
 * database. Null when sessions cannot be signed (no `SESSION_SECRET`): the account routes then
 * answer 503 and no one can sign in.
 */
export function createAccountRuntime(
  services: AppServices,
  config: AppConfig,
  auth: WebCryptoAuthProvider | null,
): AccountRuntime | null {
  if (auth === null) {
    return null;
  }
  const database = services.usage.database;
  const settings = services.settings ?? null;
  const policy = async (): Promise<AccountPolicy> => {
    try {
      return (await settings?.get("accounts")) ?? SETTINGS_GROUPS.accounts.defaults;
    } catch {
      // A settings failure must not lock people out: the seed rules apply.
      return SETTINGS_GROUPS.accounts.defaults;
    }
  };
  return {
    externalLabel: config.externalSignIn?.label ?? null,
    service: new AccountService({
      users: new SqlUserStore(database),
      resetCodes: new SqlResetCodeStore(database),
      hasher: auth,
      policy,
      setupCode: config.setupCode,
      log: (detail) => logError("account_event", detail),
    }),
    issueSessionCookie: (input) => auth.issueSessionCookie(input),
    clearSessionCookie: () => auth.clearSessionCookie(),
  };
}
