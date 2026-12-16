import { describe, expect, it } from "vitest";
import { build, GOOD_PASSWORD, setup } from "./support/accountHarness";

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

describe("user administration", () => {
  const add = async (t: ReturnType<typeof build>, name: string, role: "admin" | "dj" | "listener") =>
    expect(await t.service.createUser(name, GOOD_PASSWORD, role)).toBe("created");

  it("pages in username order with one extra row to know whether more exist", async () => {
    const t = build({ policy: { listPageSize: 2 } });
    const me = await setup(t, "aaa");
    await add(t, "bbb", "dj");
    await add(t, "ccc", "dj");
    const first = await t.service.listUsers(me.id, {});
    expect(first.users.map((u) => u.username)).toEqual(["aaa", "bbb"]);
    expect(first.users.map((u) => u.you)).toEqual([true, false]);
    expect(first.next).toBe("bbb");
    const second = await t.service.listUsers(me.id, { afterUsername: "bbb" });
    expect(second.users.map((u) => u.username)).toEqual(["ccc"]);
    expect(second.next).toBeNull();
    expect((await t.service.listUsers(me.id, { role: "dj" })).users.map((u) => u.username)).toEqual(["bbb", "ccc"]);
    expect((await t.service.listUsers(me.id, { role: "listener" })).users).toEqual([]);
  });

  it("creates only valid, unused accounts with every role", async () => {
    const t = build();
    await add(t, "Anna", "admin");
    await add(t, "bob", "listener");
    expect(await t.service.createUser("anna", GOOD_PASSWORD, "dj")).toBe("username_taken");
    expect(await t.service.createUser("x", GOOD_PASSWORD, "dj")).toBe("invalid_input");
    expect(await t.service.createUser("fine", "short", "dj")).toBe("invalid_input");
    expect((await t.users.findByUsername("anna"))?.role).toBe("admin");
    expect((await t.users.findByUsername("bob"))?.channels).toEqual({ kind: "all" });
  });

  it("never lets the actor change themselves or leaves no admin, in the service and in the store", async () => {
    const t = build();
    const first = await setup(t, "aaa");
    await add(t, "bbb", "admin");
    const second = await t.users.findByUsername("bbb");
    expect(await t.service.changeUserRole(first.id, "aaa", "dj")).toBe("self");
    expect(await t.service.deleteUser(first.id, "aaa")).toBe("self");
    expect(await t.service.changeUserRole(first.id, "nobody", "dj")).toBe("not_found");
    expect(await t.service.deleteUser(first.id, "nobody")).toBe("not_found");
    expect(await t.service.changeUserRole(first.id, "bbb", "dj")).toBe("done");
    // Only aaa is an admin now. A caller that skips the service check still cannot remove the last admin.
    expect(await t.users.changeRole(first.id, "dj")).toBe("last_admin");
    expect(await t.users.deleteById(first.id)).toBe("last_admin");
    expect(await t.users.changeRole(first.id, "admin")).toBe("changed");
    expect(await t.users.changeRole("missing", "dj")).toBe("not_found");
    expect(await t.users.deleteById("missing")).toBe("not_found");
    expect(await t.service.deleteUser(first.id, "bbb")).toBe("done");
    expect(second === null ? null : await t.users.findById(second.id)).toBeNull();
  });
});
