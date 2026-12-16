import {
  AccountService,
  SqlResetCodeStore,
  SqlUserStore,
  WebCryptoAuthProvider,
  type AccountPolicy,
} from "../../../platform/adapters/auth";
import { SETTINGS_GROUPS } from "../../../platform/settings";
import { openTestDatabase } from "../../worker/support/services";

export const SECRET = "euno-session-secret-0123456789abcdef";
export const SETUP = "correct horse";
export const POLICY: AccountPolicy = { ...SETTINGS_GROUPS.accounts.defaults };

export function build(over: { policy?: Partial<AccountPolicy>; setupCode?: string | null; now?: () => number } = {}) {
  const db = openTestDatabase();
  const hasher = new WebCryptoAuthProvider({
    session: { cookieName: "s", sessionSecret: SECRET, ttlSeconds: 60, secure: true, sameSite: "Lax", path: "/" },
    pbkdf2Iterations: 1_000,
  });
  const users = new SqlUserStore(db);
  const resetCodes = new SqlResetCodeStore(db);
  const logs: string[] = [];
  const service = new AccountService({
    users,
    resetCodes,
    hasher,
    policy: () => Promise.resolve({ ...POLICY, ...over.policy }),
    setupCode: over.setupCode === undefined ? SETUP : over.setupCode,
    nowFn: over.now ?? Date.now,
    log: (detail) => logs.push(detail),
  });
  return { db, users, resetCodes, hasher, service, logs };
}

export const GOOD_PASSWORD = "a long enough password";

export async function setup(t: ReturnType<typeof build>, username = "Station-Admin") {
  const result = await t.service.setupFirstAdmin(SETUP, username, GOOD_PASSWORD);
  if (!result.ok) throw new Error("setup failed");
  return result.user;
}

