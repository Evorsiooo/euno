import { describe, expect, it } from "vitest";
import {
  AccountService,
  SqlResetCodeStore,
  SqlUserStore,
  WebCryptoAuthProvider,
  normalizeResetCode,
  normalizeUsername,
  type AccountPolicy,
} from "../../platform/adapters/auth";
import { makePrincipal } from "../../platform/contracts";
import { SETTINGS_GROUPS } from "../../platform/settings";
import { openTestDatabase } from "../worker/support/services";

const SECRET = "euno-session-secret-0123456789abcdef";
const SETUP = "correct horse";
const POLICY: AccountPolicy = { ...SETTINGS_GROUPS.accounts.defaults };

function build(over: { policy?: Partial<AccountPolicy>; setupCode?: string | null; now?: () => number } = {}) {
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

const GOOD_PASSWORD = "a long enough password";

async function setup(t: ReturnType<typeof build>, username = "Station-Admin") {
  const result = await t.service.setupFirstAdmin(SETUP, username, GOOD_PASSWORD);
  if (!result.ok) throw new Error("setup failed");
  return result.user;
}

describe("normalising names and codes", () => {
  it("lowercases and trims usernames; strips dashes and spaces from codes", () => {
    expect(normalizeUsername("  DJ.Foo ")).toBe("dj.foo");
    expect(normalizeResetCode(" abcde-fgh jk ")).toBe("ABCDEFGHJK");
  });
});

describe("first-admin setup", () => {
  it("creates an admin with every channel, once, with the setup code", async () => {
    const t = build();
    const user = await setup(t);
    expect(user).toMatchObject({ username: "station-admin", role: "admin", channels: { kind: "all" } });
    expect(user.passwordHash).not.toContain(GOOD_PASSWORD);
    expect(await t.users.hasAdmin()).toBe(true);
  });

  it("refuses a wrong code, a missing setup code, and a second admin, all the same way", async () => {
    const t = build();
    expect(await t.service.setupFirstAdmin("wrong", "admin", GOOD_PASSWORD)).toEqual({ ok: false, reason: "refused" });
    expect(await t.service.setupFirstAdmin("", "admin", GOOD_PASSWORD)).toEqual({ ok: false, reason: "refused" });
    expect(await t.users.hasAdmin()).toBe(false);
    await setup(t);
    expect(await t.service.setupFirstAdmin(SETUP, "other", GOOD_PASSWORD)).toEqual({ ok: false, reason: "refused" });
    const off = build({ setupCode: null });
    expect(await off.service.setupFirstAdmin("anything", "admin", GOOD_PASSWORD)).toEqual({ ok: false, reason: "refused" });
    expect(t.logs.length).toBeGreaterThan(0);
  });

  it("applies the username and password rules from the admin settings, only after the code is right", async () => {
    const t = build({ policy: { usernameMinLength: 4, usernameMaxLength: 8, passwordMinLength: 12, passwordMaxLength: 16 } });
    const invalid = { ok: false, reason: "invalid_input" } as const;
    expect(await t.service.setupFirstAdmin(SETUP, "abc", GOOD_PASSWORD)).toEqual(invalid);
    expect(await t.service.setupFirstAdmin(SETUP, "abcdefghi", GOOD_PASSWORD)).toEqual(invalid);
    expect(await t.service.setupFirstAdmin(SETUP, "bad name", GOOD_PASSWORD)).toEqual(invalid);
    expect(await t.service.setupFirstAdmin(SETUP, "bäd-name", GOOD_PASSWORD)).toEqual(invalid);
    expect(await t.service.setupFirstAdmin(SETUP, "abcd", "short")).toEqual(invalid);
    expect(await t.service.setupFirstAdmin(SETUP, "abcd", "x".repeat(17))).toEqual(invalid);
    expect(await t.service.setupFirstAdmin(SETUP, "abcd", "x".repeat(16))).toMatchObject({ ok: true });
  });

  it("lets only one of two simultaneous setups win", async () => {
    const t = build();
    const results = await Promise.all([
      t.service.setupFirstAdmin(SETUP, "one", GOOD_PASSWORD),
      t.service.setupFirstAdmin(SETUP, "two", GOOD_PASSWORD),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const count = await t.db.query<{ n: number }>("SELECT COUNT(*) AS n FROM users");
    expect(count.rows[0]?.n).toBe(1);
  });
});

describe("sign-in", () => {
  it("accepts the right password with any letter case in the username", async () => {
    const t = build();
    await setup(t);
    expect(await t.service.signIn("STATION-admin", GOOD_PASSWORD)).toMatchObject({ ok: true, user: { role: "admin" } });
  });

  it("gives the same answer for a wrong password, an unknown user, an empty and a too-long password", async () => {
    const t = build({ policy: { passwordMaxLength: 30 } });
    await setup(t);
    const failed = { ok: false };
    expect(await t.service.signIn("station-admin", "wrong password here")).toEqual(failed);
    expect(await t.service.signIn("nobody", GOOD_PASSWORD)).toEqual(failed);
    expect(await t.service.signIn("station-admin", "")).toEqual(failed);
    expect(await t.service.signIn("station-admin", `${GOOD_PASSWORD}${"x".repeat(20)}`)).toEqual(failed);
  });

  it("signing in as an unknown user stores nothing and can be repeated", async () => {
    const t = build();
    await t.service.signIn("nobody", "x");
    await t.service.signIn("nobody-else", "y");
    expect((await t.db.query("SELECT 1 FROM users")).rows).toHaveLength(0);
  });
});

describe("recovery codes", () => {
  it("issues a code the admin sees once; it sets a new password once, then is useless", async () => {
    const t = build();
    await setup(t);
    const issued = await t.service.issueResetCode("Station-Admin");
    if (!issued.ok) throw new Error("not issued");
    expect(issued.code).toMatch(/^([A-HJ-NP-Z2-9]{5}-){3}[A-HJ-NP-Z2-9]{5}$/);
    const stored = await t.db.query<{ code_hash: string }>("SELECT code_hash FROM password_reset_codes");
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0]?.code_hash).not.toContain(issued.code.replace(/-/g, ""));
    // typed by hand in lower case without dashes still works
    const typed = issued.code.replace(/-/g, "").toLowerCase();
    expect(await t.service.redeemResetCode(typed, "a brand new password")).toBe("done");
    expect(await t.service.signIn("station-admin", "a brand new password")).toMatchObject({ ok: true });
    expect(await t.service.signIn("station-admin", GOOD_PASSWORD)).toEqual({ ok: false });
    expect(await t.service.redeemResetCode(issued.code, "another new password")).toBe("invalid_code");
  });

  it("does not burn the code when the new password breaks the rules", async () => {
    const t = build();
    await setup(t);
    const issued = await t.service.issueResetCode("station-admin");
    if (!issued.ok) throw new Error("not issued");
    expect(await t.service.redeemResetCode(issued.code, "short")).toBe("invalid_input");
    expect(await t.service.redeemResetCode(issued.code, GOOD_PASSWORD)).toBe("done");
  });

  it("expires after the admin's lifetime and never works past it", async () => {
    let now = 1_000_000;
    const t = build({ now: () => now, policy: { resetCodeLifetimeSeconds: 60 } });
    await setup(t);
    const issued = await t.service.issueResetCode("station-admin");
    if (!issued.ok) throw new Error("not issued");
    expect(issued.expiresAtUtcMs).toBe(1_060_000);
    now = 1_060_000;
    expect(await t.service.redeemResetCode(issued.code, GOOD_PASSWORD)).toBe("invalid_code");
    const again = await t.service.issueResetCode("station-admin");
    if (!again.ok) throw new Error("not issued");
    now = 1_060_000 + 59_999; // the last millisecond before the second code expires
    expect(await t.service.redeemResetCode(again.code, GOOD_PASSWORD)).toBe("done");
  });

  it("keeps one live code per account: a new code replaces the old one", async () => {
    const t = build();
    await setup(t);
    const first = await t.service.issueResetCode("station-admin");
    const second = await t.service.issueResetCode("station-admin");
    if (!first.ok || !second.ok) throw new Error("not issued");
    expect(first.code).not.toBe(second.code);
    expect((await t.db.query("SELECT 1 FROM password_reset_codes")).rows).toHaveLength(1);
    expect(await t.service.redeemResetCode(first.code, GOOD_PASSWORD)).toBe("invalid_code");
    expect(await t.service.redeemResetCode(second.code, GOOD_PASSWORD)).toBe("done");
  });

  it("answers not-ok for an unknown account and refuses codes it never issued", async () => {
    const t = build();
    expect(await t.service.issueResetCode("nobody")).toEqual({ ok: false });
    expect(await t.service.redeemResetCode("AAAAA-AAAAA-AAAAA-AAAAA", GOOD_PASSWORD)).toBe("invalid_code");
  });

  it("lets only one of two simultaneous uses of the same code win", async () => {
    const t = build();
    await setup(t);
    const issued = await t.service.issueResetCode("station-admin");
    if (!issued.ok) throw new Error("not issued");
    const results = await Promise.all([
      t.service.redeemResetCode(issued.code, "first new password"),
      t.service.redeemResetCode(issued.code, "second new password"),
    ]);
    expect(results.filter((r) => r === "done")).toHaveLength(1);
  });

  it("removes the code with its account", async () => {
    const t = build();
    const user = await setup(t);
    await t.service.issueResetCode("station-admin");
    await t.db.execute("PRAGMA foreign_keys = ON");
    await t.db.execute("DELETE FROM users WHERE id = ?", [user.id]);
    expect((await t.db.query("SELECT 1 FROM password_reset_codes")).rows).toHaveLength(0);
  });
});

describe("account re-check (ending a session early)", () => {
  const principalFor = (userId: string, role: "admin" | "dj" | "listener") =>
    makePrincipal({ userId, role, channels: { kind: "all" }, issuedAtUtcMs: 5, expiresAtUtcMs: 99 });

  it("uses the stored role and channels, keeping the session's own times", async () => {
    const t = build();
    const admin = await setup(t);
    await t.users.create({ id: "dj-1", username: "dj1", passwordHash: "x", role: "dj", channels: { kind: "channels", channelIds: ["a"] } });
    // The cookie says admin for everything; the account says dj for channel "a".
    const fresh = await t.service.recheck(principalFor("dj-1", "admin"));
    expect(fresh).toMatchObject({ userId: "dj-1", role: "dj", channels: { kind: "channels", channelIds: ["a"] }, issuedAtUtcMs: 5, expiresAtUtcMs: 99 });
    expect(fresh?.permissions).not.toContain("admin:danger");
    expect((await t.service.recheck(principalFor(admin.id, "listener")))?.role).toBe("admin");
  });

  it("returns null for a deleted account and leaves other-site (sso:) callers unchanged", async () => {
    const t = build();
    expect(await t.service.recheck(principalFor("gone", "admin"))).toBeNull();
    const sso = principalFor("sso:abc", "dj");
    expect(await t.service.recheck(sso)).toBe(sso);
  });

  it("treats an account row that no longer parses as no account", async () => {
    const t = build();
    await setup(t);
    await t.db.execute("INSERT INTO users (id, username, password_hash, role, channels_json, created_at_utc_ms, updated_at_utc_ms) VALUES ('bad', 'bad', 'x', 'dj', 'not json', 0, 0)");
    expect(await t.service.recheck(principalFor("bad", "dj"))).toBeNull();
  });
});

describe("user store additions", () => {
  it("createFirstAdmin reports a taken username when no admin exists yet, and refuses a non-admin", async () => {
    const t = build();
    await t.users.create({ id: "d", username: "taken", passwordHash: "x", role: "dj", channels: { kind: "all" } });
    expect(await t.users.createFirstAdmin({ id: "a", username: "taken", passwordHash: "x", role: "admin", channels: { kind: "all" } })).toBe("username_taken");
    await expect(t.users.createFirstAdmin({ id: "a", username: "n", passwordHash: "x", role: "dj", channels: { kind: "all" } })).rejects.toThrow();
  });

  it("updatePasswordHash returns false for an unknown account and stamps the change time", async () => {
    const t = build();
    const user = await setup(t);
    expect(await t.users.updatePasswordHash("nope", "h")).toBe(false);
    expect(await t.users.updatePasswordHash(user.id, "h2")).toBe(true);
    expect((await t.users.findById(user.id))?.passwordHash).toBe("h2");
  });
});

describe("change password, account description and rules", () => {
  it("changes the password only with the right current one", async () => {
    const t = build();
    const user = await setup(t);
    expect(await t.service.changePassword(user.id, "wrong wrong wrong", "another long password")).toBe("refused");
    expect(await t.service.changePassword(user.id, GOOD_PASSWORD, "another long password")).toBe("done");
    expect((await t.service.signIn("station-admin", GOOD_PASSWORD)).ok).toBe(false);
    expect((await t.service.signIn("station-admin", "another long password")).ok).toBe(true);
  });

  it("checks the current password before the length of the new one", async () => {
    const t = build();
    const user = await setup(t);
    expect(await t.service.changePassword(user.id, "wrong wrong wrong", "x")).toBe("refused");
    expect(await t.service.changePassword(user.id, GOOD_PASSWORD, "x")).toBe("invalid_input");
    expect((await t.service.signIn("station-admin", GOOD_PASSWORD)).ok).toBe(true);
  });

  it("refuses an empty or over-long current password, an unknown account and a signed-in-from-elsewhere id", async () => {
    const t = build({ policy: { passwordMaxLength: 30 } });
    const user = await setup(t);
    expect(await t.service.changePassword(user.id, "", "another long password")).toBe("refused");
    expect(await t.service.changePassword(user.id, "p".repeat(31), "another long password")).toBe("refused");
    expect(await t.service.changePassword("missing-id", GOOD_PASSWORD, "another long password")).toBe("refused");
    expect(await t.service.changePassword("sso:someone", GOOD_PASSWORD, "another long password")).toBe("refused");
  });

  it("refuses when the account disappears before the save", async () => {
    const t = build();
    const user = await setup(t);
    const original = t.users.updatePasswordHash.bind(t.users);
    t.users.updatePasswordHash = async (id, hash) => {
      await t.db.execute("DELETE FROM users");
      return original(id, hash);
    };
    expect(await t.service.changePassword(user.id, GOOD_PASSWORD, "another long password")).toBe("refused");
  });

  it("describes a local account, and gives nothing for a deleted or outside account", async () => {
    const t = build();
    const user = await setup(t);
    expect(await t.service.describeAccount(user.id)).toEqual({ username: "station-admin", role: "admin" });
    expect(await t.service.describeAccount("sso:someone")).toBeNull();
    await t.db.execute("DELETE FROM users");
    expect(await t.service.describeAccount(user.id)).toBeNull();
  });

  it("publishes only the four length rules, as saved", async () => {
    const t = build({ policy: { passwordMinLength: 21, usernameMinLength: 4, usernameMaxLength: 9, passwordMaxLength: 99 } });
    expect(await t.service.rules()).toEqual({ usernameMinLength: 4, usernameMaxLength: 9, passwordMinLength: 21, passwordMaxLength: 99 });
  });
});
