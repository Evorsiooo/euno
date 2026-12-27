import { sha256Hex } from "../../contracts";
import {
  makePrincipal,
  normalizeUsername,
  type AccountOperations,
  type AccountRules,
  type ChangePasswordResult,
  type CreateUserResult,
  type UserChangeResult,
  type UserListPage,
  type UserRole,
  type IssueResetCodeResult,
  type RedeemResetCodeResult,
  type SetupResult,
  type SignInResult,
  type PasswordHasher,
  type ResetCodeStore,
  type SessionPrincipal,
  type UserStore,
} from "../../contracts";
export { normalizeUsername };
import { constantTimeEqualBytes } from "./cryptoHelpers";

/** The admin's `accounts` settings (read on every call, so a saved change applies at once). */
export interface AccountPolicy {
  readonly usernameMinLength: number;
  readonly usernameMaxLength: number;
  readonly passwordMinLength: number;
  readonly passwordMaxLength: number;
  readonly resetCodeLifetimeSeconds: number;
  readonly listPageSize: number;
}

export interface AccountServiceOptions {
  readonly users: UserStore;
  readonly resetCodes: ResetCodeStore;
  readonly hasher: PasswordHasher;
  readonly policy: () => Promise<AccountPolicy>;
  /** The deployer's one-time setup code. Null: first-admin setup is switched off. */
  readonly setupCode: string | null;
  readonly nowFn?: () => number;
  /** Receives detail for server logs. Never shown to visitors. */
  readonly log?: (detail: string) => void;
}

/** Username form: letters are lowercased and the set is closed, so lookalike names cannot be registered. */
const USERNAME_PATTERN = /^[a-z0-9._-]+$/;
/** No 0, 1, I or O: a code read aloud or copied by hand stays unambiguous. 32 symbols, so one byte maps evenly. */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 20;
const CODE_GROUP = 5;


/** Drops spaces and dashes and uppercases, so a code typed by hand still matches. */
export function normalizeResetCode(raw: string): string {
  return raw.replace(/[\s-]/g, "").toUpperCase();
}

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

/** A code a person can read and type: 20 characters without lookalikes, in groups. */
export function makeOneTimeCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  const symbols = Array.from(bytes, (b) => CODE_ALPHABET.charAt(b & 31));
  const groups: string[] = [];
  for (let i = 0; i < symbols.length; i += CODE_GROUP) {
    groups.push(symbols.slice(i, i + CODE_GROUP).join(""));
  }
  return groups.join("-");
}

/**
 * Sign-in, first-admin setup and one-time recovery codes (ADR 0004). Returns plain results; the
 * routes turn every failure into the same vague answer, and the reasons go to the log only.
 */
export class AccountService implements AccountOperations {
  private dummyHash: Promise<string> | null = null;
  private readonly nowFn: () => number;
  private readonly log: (detail: string) => void;

  constructor(private readonly options: AccountServiceOptions) {
    this.nowFn = options.nowFn ?? Date.now;
    this.log = options.log ?? (() => undefined);
  }

  /** Same answer and about the same work for an unknown user and a wrong password. */
  async signIn(username: string, password: string): Promise<SignInResult> {
    const policy = await this.options.policy();
    if (password.length === 0 || password.length > policy.passwordMaxLength) {
      return { ok: false };
    }
    const user = await this.options.users.findByUsername(normalizeUsername(username));
    if (user === null) {
      await this.options.hasher.verifyPassword(password, await this.getDummyHash());
      return { ok: false };
    }
    return (await this.options.hasher.verifyPassword(password, user.passwordHash)) ? { ok: true, user } : { ok: false };
  }

  /** Creates the first admin when the setup code matches and no admin exists. Never works twice. */
  async setupFirstAdmin(setupCode: string, username: string, password: string): Promise<SetupResult> {
    const expected = this.options.setupCode;
    if (expected === null || !(await this.setupCodeMatches(expected, setupCode))) {
      this.log("setup refused: setup code missing or wrong");
      return { ok: false, reason: "refused" };
    }
    if (await this.options.users.hasAdmin()) {
      this.log("setup refused: an admin already exists");
      return { ok: false, reason: "refused" };
    }
    const name = normalizeUsername(username);
    const policy = await this.options.policy();
    if (!this.usernameOk(name, policy) || !this.passwordOk(password, policy)) {
      return { ok: false, reason: "invalid_input" };
    }
    const id = crypto.randomUUID();
    const passwordHash = await this.options.hasher.hashPassword(password);
    const outcome = await this.options.users.createFirstAdmin({
      id,
      username: name,
      passwordHash,
      role: "admin",
      channels: { kind: "all" },
    });
    if (outcome !== "created") {
      this.log(`setup refused: ${outcome}`);
      return { ok: false, reason: "refused" };
    }
    const user = await this.options.users.findById(id);
    return user === null ? { ok: false, reason: "refused" } : { ok: true, user };
  }

  /** The admin gets the code once, here. Only its hash is stored. */
  async issueResetCode(username: string): Promise<IssueResetCodeResult> {
    const user = await this.options.users.findByUsername(normalizeUsername(username));
    if (user === null) {
      return { ok: false };
    }
    const policy = await this.options.policy();
    const code = makeOneTimeCode();
    const expiresAtUtcMs = Math.trunc(this.nowFn()) + policy.resetCodeLifetimeSeconds * 1_000;
    await this.options.resetCodes.issue(user.id, await sha256Hex(normalizeResetCode(code)), expiresAtUtcMs);
    return { ok: true, code, expiresAtUtcMs };
  }

  /** Sets a new password with a valid code. The code is checked for form first, so a typo in the password does not burn it. */
  async redeemResetCode(code: string, newPassword: string): Promise<RedeemResetCodeResult> {
    const policy = await this.options.policy();
    if (!this.passwordOk(newPassword, policy)) {
      return "invalid_input";
    }
    const passwordHash = await this.options.hasher.hashPassword(newPassword);
    const userId = await this.options.resetCodes.redeem(await sha256Hex(normalizeResetCode(code)), Math.trunc(this.nowFn()));
    if (userId === null) {
      return "invalid_code";
    }
    if (!(await this.options.users.updatePasswordHash(userId, passwordHash))) {
      this.log("reset code used for an account that no longer exists");
      return "invalid_code";
    }
    return "done";
  }

  /**
   * Re-reads the account behind a session cookie (ADR 0004, "Ending a session early"). Gives the
   * principal with the stored role and channels, or null when the account is gone. Sign-in
   * tokens from other sites (`sso:` ids) have no local account and are returned unchanged.
   */
  async recheck(principal: SessionPrincipal): Promise<SessionPrincipal | null> {
    if (principal.userId.startsWith("sso:")) {
      return principal;
    }
    const user = await this.options.users.findById(principal.userId);
    return user === null
      ? null
      : makePrincipal({
          userId: user.id,
          role: user.role,
          channels: user.channels,
          issuedAtUtcMs: principal.issuedAtUtcMs,
          expiresAtUtcMs: principal.expiresAtUtcMs,
        });
  }

  /**
   * Checks the current password first (the same work whether or not it is right), then the new one's length, so a
   * short new password does not hide a wrong current one. Other signed-in sessions stay valid: sessions are signed
   * cookies with no stored list to end (ux-spec 3.6).
   */
  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<ChangePasswordResult> {
    if (userId.startsWith("sso:")) {
      return "refused";
    }
    const policy = await this.options.policy();
    const user = await this.options.users.findById(userId);
    const stored = user?.passwordHash ?? (await this.getDummyHash());
    const currentOk =
      currentPassword.length > 0 &&
      currentPassword.length <= policy.passwordMaxLength &&
      (await this.options.hasher.verifyPassword(currentPassword, stored));
    if (user === null || !currentOk) {
      return "refused";
    }
    if (!this.passwordOk(newPassword, policy)) {
      return "invalid_input";
    }
    const passwordHash = await this.options.hasher.hashPassword(newPassword);
    return (await this.options.users.updatePasswordHash(user.id, passwordHash)) ? "done" : "refused";
  }

  /** Asked again before a change that decides who gets in. */
  async confirmPassword(userId: string, password: string): Promise<boolean> {
    if (userId.startsWith("sso:")) return false;
    const policy = await this.options.policy();
    const user = await this.options.users.findById(userId);
    const stored = user?.passwordHash ?? (await this.getDummyHash());
    const ok = password.length > 0 && password.length <= policy.passwordMaxLength && (await this.options.hasher.verifyPassword(password, stored));
    return user !== null && ok;
  }

  async changeUsername(userId: string, currentPassword: string, username: string): Promise<"done" | "refused" | "invalid_input" | "username_taken"> {
    if (!(await this.confirmPassword(userId, currentPassword))) return "refused";
    const name = normalizeUsername(username);
    if (!this.usernameOk(name, await this.options.policy())) return "invalid_input";
    const outcome = await this.options.users.updateUsername(userId, name);
    if (outcome === "changed") return "done";
    return outcome === "username_taken" ? "username_taken" : "refused";
  }

  async describeAccount(userId: string): Promise<{ readonly username: string; readonly role: UserRole } | null> {
    if (userId.startsWith("sso:")) {
      return null;
    }
    const user = await this.options.users.findById(userId);
    return user === null ? null : { username: user.username, role: user.role };
  }

  async listUsers(actorId: string, query: { readonly role?: UserRole; readonly afterUsername?: string }): Promise<UserListPage> {
    const { listPageSize } = await this.options.policy();
    // One extra row tells whether another page exists, without a second query.
    const rows = await this.options.users.list({ ...query, limit: listPageSize + 1 });
    const page = rows.slice(0, listPageSize);
    const last = page[page.length - 1];
    return {
      users: page.map((u) => ({ id: u.id, username: u.username, role: u.role, createdAtUtcMs: u.createdAtUtcMs, you: u.id === actorId })),
      next: rows.length > listPageSize && last !== undefined ? last.username : null,
    };
  }

  async createUser(username: string, password: string, role: UserRole): Promise<CreateUserResult> {
    const name = normalizeUsername(username);
    const policy = await this.options.policy();
    if (!this.usernameOk(name, policy) || !this.passwordOk(password, policy)) {
      return "invalid_input";
    }
    const outcome = await this.options.users.create({
      id: crypto.randomUUID(),
      username: name,
      passwordHash: await this.options.hasher.hashPassword(password),
      role,
      channels: { kind: "all" },
    });
    return outcome === "created" ? "created" : "username_taken";
  }

  async changeUserRole(actorId: string, username: string, role: UserRole): Promise<UserChangeResult> {
    const target = await this.options.users.findByUsername(normalizeUsername(username));
    if (target === null) {
      return "not_found";
    }
    if (target.id === actorId) {
      return "self";
    }
    const outcome = await this.options.users.changeRole(target.id, role);
    return outcome === "changed" ? "done" : outcome;
  }

  async deleteUser(actorId: string, username: string): Promise<UserChangeResult> {
    const target = await this.options.users.findByUsername(normalizeUsername(username));
    if (target === null) {
      return "not_found";
    }
    if (target.id === actorId) {
      return "self";
    }
    const outcome = await this.options.users.deleteById(target.id);
    return outcome === "deleted" ? "done" : outcome;
  }

  async rules(): Promise<AccountRules> {
    const { usernameMinLength, usernameMaxLength, passwordMinLength, passwordMaxLength } = await this.options.policy();
    return { usernameMinLength, usernameMaxLength, passwordMinLength, passwordMaxLength };
  }

  private usernameOk(name: string, policy: AccountPolicy): boolean {
    return name.length >= policy.usernameMinLength && name.length <= policy.usernameMaxLength && USERNAME_PATTERN.test(name);
  }

  private passwordOk(password: string, policy: AccountPolicy): boolean {
    return password.length >= policy.passwordMinLength && password.length <= policy.passwordMaxLength;
  }

  /** Compares hashes of both values, so neither the length nor the content of the real code leaks through timing. */
  private async setupCodeMatches(expected: string, given: string): Promise<boolean> {
    return constantTimeEqualBytes(await sha256(expected), await sha256(given));
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= this.options.hasher.hashPassword(crypto.randomUUID());
    return this.dummyHash;
  }
}
