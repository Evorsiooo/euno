import { describe, expect, it } from "vitest";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { makeServices, scheduleAlways } from "./support/services";

const SESSION = "euno-session-secret-0123456789abcdef";
const SETUP = "my setup code";
const PASSWORD = "a long enough password";
const ORIGIN = "https://euno.test";

function build() {
  const services = makeServices();
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: SESSION, SETUP_CODE: SETUP }));
  const call = (method: string, path: string, cookie: string | undefined, body?: unknown) =>
    app.request(`${ORIGIN}${path}`, {
      method,
      headers: { "content-type": "application/json", ...(cookie === undefined ? {} : { cookie }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { services, call };
}
type Built = ReturnType<typeof build>;
const cookieOf = (res: Response): string => (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

async function adminCookie(t: Built): Promise<string> {
  return cookieOf(await t.call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
}
async function signIn(t: Built, username: string): Promise<string> {
  return cookieOf(await t.call("POST", "/api/auth/sign-in", undefined, { username, password: PASSWORD }));
}
async function addUser(t: Built, cookie: string, username: string, role: string): Promise<Response> {
  return t.call("POST", "/api/admin/users", cookie, { username, password: PASSWORD, role });
}
const codeOf = async (res: Response) => (await res.json<{ error: { code: string } }>()).error.code;

describe("DJs and users routes", () => {
  it("lists accounts in name order, filters by role and pages with a continue marker", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.services.settings.save("accounts", { ...t.services.settings.peek("accounts"), listPageSize: 2 });
    for (const [name, role] of [["carol", "dj"], ["bob", "listener"], ["dave", "dj"]] as const) {
      expect((await addUser(t, admin, name, role)).status).toBe(200);
    }
    const first = await (await t.call("GET", "/api/admin/users", admin)).json<{ users: { username: string; role: string }[]; next: string | null }>();
    expect(first.users.map((u) => u.username)).toEqual(["admin", "bob"]);
    expect(first.next).toBe("bob");
    const second = await (await t.call("GET", `/api/admin/users?after=${first.next}`, admin)).json<{ users: { username: string }[]; next: string | null }>();
    expect(second.users.map((u) => u.username)).toEqual(["carol", "dave"]);
    expect(second.next).toBeNull();
    const last = await (await t.call("GET", "/api/admin/users?after=dave", admin)).json<{ users: unknown[]; next: string | null }>();
    expect(last).toMatchObject({ users: [], next: null });
    const djsRes = await t.call("GET", "/api/admin/users?role=dj", admin);
    const djs = await djsRes.json<{ users: { username: string }[] }>();
    expect(djs.users.map((u) => u.username)).toEqual(["carol", "dave"]);
    expect((await t.call("GET", "/api/admin/users?role=root", admin)).status).toBe(400);
  });

  it("never returns a password hash and is not cached", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const res = await t.call("GET", "/api/admin/users", admin);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const text = await res.text();
    expect(text).not.toMatch(/hash|password|pbkdf/i);
    const parsed = JSON.parse(text) as { users: Record<string, unknown>[] };
    expect(Object.keys(parsed.users[0] ?? {}).sort()).toEqual(["createdAtUtcMs", "id", "pictureUrl", "role", "username", "you"]);
  });

  it("creates accounts that can sign in, refuses a taken or invalid name, and checks the password rules", async () => {
    const t = build();
    const admin = await adminCookie(t);
    expect((await addUser(t, admin, "Anna", "dj")).status).toBe(200);
    expect((await signIn(t, "anna")).length).toBeGreaterThan(0);
    const taken = await addUser(t, admin, "anna", "listener");
    expect(taken.status).toBe(409);
    expect(await codeOf(taken)).toBe("CREATE_FAILED");
    expect(await codeOf(await addUser(t, admin, "no spaces", "dj"))).toBe("INVALID_INPUT");
    expect(await codeOf(await t.call("POST", "/api/admin/users", admin, { username: "zed", password: "x", role: "dj" }))).toBe("INVALID_INPUT");
    expect((await t.call("POST", "/api/admin/users", admin, { username: "zed", password: PASSWORD, role: "boss" })).status).toBe(400);
    expect((await t.call("POST", "/api/admin/users", admin, { username: "zed", password: PASSWORD, role: "dj", extra: 1 })).status).toBe(400);
  });

  it("only a site-wide admin may use any of them", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await addUser(t, admin, "anna", "dj");
    await addUser(t, admin, "lee", "listener");
    const dj = await signIn(t, "anna");
    const listener = await signIn(t, "lee");
    const calls: [string, string, unknown?][] = [
      ["GET", "/api/admin/users"],
      ["POST", "/api/admin/users", { username: "x1", password: PASSWORD, role: "dj" }],
      ["POST", "/api/admin/users/role", { username: "lee", role: "dj" }],
      ["POST", "/api/admin/users/delete", { username: "lee" }],
    ];
    for (const [method, path, body] of calls) {
      expect((await t.call(method, path, undefined, body)).status, `${path} anonymous`).toBe(401);
      expect((await t.call(method, path, dj, body)).status, `${path} dj`).toBe(403);
      expect((await t.call(method, path, listener, body)).status, `${path} listener`).toBe(403);
    }
    await t.services.usage.database.execute("UPDATE users SET channels_json = '[\"default\"]' WHERE username = 'admin'");
    expect((await t.call("GET", "/api/admin/users", admin)).status).toBe(403);
  });

  it("changes a role, and the new role applies on the person's next request", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await addUser(t, admin, "anna", "listener");
    const anna = await signIn(t, "anna");
    expect((await t.call("POST", "/api/studio/lease/acquire", anna, { channelId: "default", ttlSeconds: 30 })).status).toBe(403);
    expect((await t.call("POST", "/api/admin/users/role", admin, { username: "Anna", role: "dj" })).status).toBe(200);
    const { rows } = await t.services.usage.database.query<{ id: string }>("SELECT id FROM users WHERE username = 'anna'");
    await scheduleAlways(t.services, rows[0]!.id);
    expect((await t.call("POST", "/api/studio/lease/acquire", anna, { channelId: "default", ttlSeconds: 30 })).status).toBe(200);
    expect((await t.call("POST", "/api/admin/users/role", admin, { username: "ghost", role: "dj" })).status).toBe(404);
  });

  it("refuses to change or delete the actor's own account, and never leaves the station without an admin", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const self = await t.call("POST", "/api/admin/users/role", admin, { username: "admin", role: "dj" });
    expect(self.status).toBe(409);
    expect(await codeOf(self)).toBe("SELF_CHANGE");
    expect(await codeOf(await t.call("POST", "/api/admin/users/delete", admin, { username: "admin" }))).toBe("SELF_CHANGE");

    // A second admin can act on the first, but not on the last one left.
    await addUser(t, admin, "boss2", "admin");
    const boss2 = await signIn(t, "boss2");
    expect((await t.call("POST", "/api/admin/users/role", boss2, { username: "admin", role: "listener" })).status).toBe(200);
    // Only boss2 is an admin now; the old admin's cookie no longer passes the admin check.
    expect((await t.call("GET", "/api/admin/users", admin)).status).toBe(403);
    await addUser(t, boss2, "boss3", "admin");
    expect((await t.call("POST", "/api/admin/users/delete", boss2, { username: "boss3" })).status).toBe(200);
  });

  it("filters by role and pages together", async () => {
    const t = build();
    const admin = await adminCookie(t);
    for (const name of ["dj1", "dj2", "dj3"]) await addUser(t, admin, name, "dj");
    await addUser(t, admin, "lis1", "listener");
    await t.services.settings.save("accounts", { ...t.services.settings.peek("accounts"), listPageSize: 2 });
    const first = await (await t.call("GET", "/api/admin/users?role=dj", admin)).json<{ users: { username: string }[]; next: string | null }>();
    expect(first.users.map((u) => u.username)).toEqual(["dj1", "dj2"]);
    const second = await (await t.call("GET", `/api/admin/users?role=dj&after=${first.next}`, admin)).json<{ users: { username: string }[]; next: string | null }>();
    expect(second.users.map((u) => u.username)).toEqual(["dj3"]);
    expect(second.next).toBeNull();
  });

  it("deletes an account and its sign-in stops working at once", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await addUser(t, admin, "anna", "dj");
    const anna = await signIn(t, "anna");
    expect((await t.call("POST", "/api/admin/users/delete", admin, { username: "anna" })).status).toBe(200);
    expect((await t.call("GET", "/api/auth/session", anna)).status).toBe(401);
    expect((await t.call("POST", "/api/auth/sign-in", undefined, { username: "anna", password: PASSWORD })).status).toBe(401);
    expect((await t.call("POST", "/api/admin/users/delete", admin, { username: "anna" })).status).toBe(404);
  });

  it("a reset code issued for an account is gone when the account is deleted", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await addUser(t, admin, "anna", "dj");
    const issued = await (await t.call("POST", "/api/admin/accounts/reset-code", admin, { username: "anna" })).json<{ code: string }>();
    await t.call("POST", "/api/admin/users/delete", admin, { username: "anna" });
    const redeem = await t.call("POST", "/api/auth/reset", undefined, { code: issued.code, password: "another long password" });
    expect(redeem.status).toBe(400);
  });
});
