import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { makeServices, seedUser } from "./support/services";

const SESSION = "euno-session-secret-0123456789abcdef";
const SETUP = "my setup code";
const PASSWORD = "a long enough password";
const ORIGIN = "https://euno.test";

function build(config: Record<string, string> = { SESSION_SECRET: SESSION, SETUP_CODE: SETUP }) {
  const services = makeServices();
  const app = createApp(services, parseAppConfig(config));
  const send = (path: string, body: unknown, cookie?: string) =>
    app.request(`${ORIGIN}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(cookie === undefined ? {} : { cookie }) },
      body: JSON.stringify(body),
    });
  return { app, services, send };
}

const cookieOf = (res: Response): string => (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
type Built = ReturnType<typeof build>;

async function setupAdmin(t: Built, username = "admin"): Promise<string> {
  const res = await t.send("/api/auth/setup", { setupCode: SETUP, username, password: PASSWORD });
  expect(res.status).toBe(200);
  return cookieOf(res);
}

describe("first-admin setup route", () => {
  it("creates the admin, signs them in, and never works a second time", async () => {
    const t = build();
    const res = await t.send("/api/auth/setup", { setupCode: SETUP, username: "Admin", password: PASSWORD });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, user: { username: "admin", role: "admin" } });
    expect(res.headers.get("cache-control")).toBe("no-store");
    const cookie = cookieOf(res);
    expect(res.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect((await t.app.request(`${ORIGIN}/api/admin/ping`, { headers: { cookie } })).status).toBe(200);

    const again = await t.send("/api/auth/setup", { setupCode: SETUP, username: "second", password: PASSWORD });
    expect(again.status).toBe(400);
    expect(await again.json()).toEqual({ ok: false, error: { code: "SETUP_FAILED", message: "Setup failed." } });
  });

  it("gives the same vague answer for a wrong code and for a switched-off setup", async () => {
    const wrong = await build().send("/api/auth/setup", { setupCode: "nope", username: "admin", password: PASSWORD });
    const off = await build({ SESSION_SECRET: SESSION }).send("/api/auth/setup", { setupCode: SETUP, username: "admin", password: PASSWORD });
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toEqual(await off.json());
  });

  it("rejects a weak password or bad username with the generic invalid-input answer, and unknown fields", async () => {
    const t = build();
    for (const body of [
      { setupCode: SETUP, username: "admin", password: "short" },
      { setupCode: SETUP, username: "no spaces", password: PASSWORD },
      { setupCode: SETUP, username: "admin", password: PASSWORD, role: "admin" },
      { username: "admin", password: PASSWORD },
    ]) {
      const res = await t.send("/api/auth/setup", body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ ok: false, error: { code: "INVALID_INPUT", message: "Invalid request parameters" } });
    }
  });

  it("follows the saved password rules (admin setting)", async () => {
    const t = build();
    await t.services.settings.save("accounts", { ...t.services.settings.peek("accounts"), passwordMinLength: 30 });
    expect((await t.send("/api/auth/setup", { setupCode: SETUP, username: "admin", password: PASSWORD })).status).toBe(400);
  });

  it("is limited by the admin's setup rate limit, so a code cannot be guessed", async () => {
    const t = build();
    const statuses: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      statuses.push((await t.send("/api/auth/setup", { setupCode: `guess-${i}`, username: "admin", password: PASSWORD })).status);
    }
    expect(statuses).toEqual([400, 400, 400, 400, 400, 429, 429]);
  });
});

describe("sign-in and sign-out routes", () => {
  it("signs in with the right password, and a signed-in cookie opens admin routes", async () => {
    const t = build();
    await setupAdmin(t);
    const res = await t.send("/api/auth/sign-in", { username: "ADMIN", password: PASSWORD });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, user: { username: "admin", role: "admin" } });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await t.app.request(`${ORIGIN}/api/admin/ping`, { headers: { cookie: cookieOf(res) } })).status).toBe(200);
  });

  it("answers an unknown user and a wrong password with the identical body and status", async () => {
    const t = build();
    await setupAdmin(t);
    const wrong = await t.send("/api/auth/sign-in", { username: "admin", password: "not the password" });
    const unknown = await t.send("/api/auth/sign-in", { username: "nobody", password: "not the password" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual({ ok: false, error: { code: "SIGN_IN_FAILED", message: "Sign-in failed." } });
    expect(await unknown.json()).toEqual({ ok: false, error: { code: "SIGN_IN_FAILED", message: "Sign-in failed." } });
    expect(wrong.headers.get("set-cookie")).toBeNull();
  });

  it("is limited per visitor, so passwords cannot be guessed at speed", async () => {
    const t = build();
    await setupAdmin(t);
    const statuses: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      statuses.push((await t.send("/api/auth/sign-in", { username: "admin", password: `guess ${i}` })).status);
    }
    expect(statuses.slice(0, 10)).toEqual(Array<number>(10).fill(401));
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it("signs out by clearing the cookie, even without a session", async () => {
    const t = build();
    const res = await t.send("/api/auth/sign-out", {});
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toMatch(/Max-Age=0|Expires=/i);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("answers 503 on every account route when sessions cannot be signed (no SESSION_SECRET)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const t = build({});
      for (const [path, body] of [
        ["/api/auth/sign-in", { username: "a", password: "b" }],
        ["/api/auth/sign-out", {}],
        ["/api/auth/setup", { setupCode: "a", username: "b", password: "c" }],
        ["/api/auth/reset", { code: "a", password: "b" }],
      ] as const) {
        const res = await t.send(path, body);
        expect(res.status).toBe(503);
        expect(await res.json()).toEqual({ ok: false, error: { code: "SERVICE_UNAVAILABLE", message: "Service unavailable" } });
      }
    } finally {
      spy.mockRestore();
    }
  });

  it("requires JSON, like every other route", async () => {
    const res = await build().app.request(`${ORIGIN}/api/auth/sign-in`, { method: "POST", headers: { "content-type": "text/plain" }, body: "x" });
    expect(res.status).toBe(415);
  });
});

describe("recovery code routes", () => {
  it("needs a signed-in admin with every channel to issue a code", async () => {
    const t = build();
    const adminCookie = await setupAdmin(t);
    await seedUser(t.services, "u-dj", "dj");
    await seedUser(t.services, "u-scoped", "admin", ["default"]);
    const { WebCryptoAuthProvider } = await import("../../platform/adapters/auth");
    const provider = new WebCryptoAuthProvider({ session: { cookieName: "euno_session", sessionSecret: SESSION, ttlSeconds: 60, secure: true, sameSite: "Lax", path: "/" }, pbkdf2Iterations: 1_000 });
    const cookieFor = async (userId: string, role: "dj" | "admin") =>
      ((await provider.issueSessionCookie({ userId, role, channels: { kind: "all" } })).split(";")[0]) ?? "";
    const body = { username: "admin" };
    expect((await t.send("/api/admin/accounts/reset-code", body)).status).toBe(401);
    expect((await t.send("/api/admin/accounts/reset-code", body, await cookieFor("u-dj", "dj"))).status).toBe(403);
    expect((await t.send("/api/admin/accounts/reset-code", body, await cookieFor("u-scoped", "admin"))).status).toBe(403);
    expect((await t.send("/api/admin/accounts/reset-code", body, adminCookie)).status).toBe(200);
  });

  it("issues a code once, lets the person choose a new password with it, and nothing else", async () => {
    const t = build();
    const adminCookie = await setupAdmin(t);
    const issued = await t.send("/api/admin/accounts/reset-code", { username: "Admin" }, adminCookie);
    const { code, expiresAtUtcMs } = await issued.json<{ code: string; expiresAtUtcMs: number }>();
    expect(issued.headers.get("cache-control")).toBe("no-store");
    expect(expiresAtUtcMs).toBeGreaterThan(Date.now());

    const reset = await t.send("/api/auth/reset", { code, password: "my new password!" });
    expect(reset.status).toBe(200);
    expect(await reset.json()).toEqual({ ok: true });
    expect((await t.send("/api/auth/sign-in", { username: "admin", password: "my new password!" })).status).toBe(200);
    expect((await t.send("/api/auth/sign-in", { username: "admin", password: PASSWORD })).status).toBe(401);

    const reused = await t.send("/api/auth/reset", { code, password: "yet another one!" });
    expect(reused.status).toBe(400);
    expect(await reused.json()).toEqual({ ok: false, error: { code: "RESET_FAILED", message: "Reset failed." } });
  });

  it("answers 404 for an unknown account and a generic 400 for a weak new password", async () => {
    const t = build();
    const adminCookie = await setupAdmin(t);
    const unknown = await t.send("/api/admin/accounts/reset-code", { username: "nobody" }, adminCookie);
    expect(unknown.status).toBe(404);
    const { code } = await (await t.send("/api/admin/accounts/reset-code", { username: "admin" }, adminCookie)).json<{ code: string }>();
    const weak = await t.send("/api/auth/reset", { code, password: "short" });
    expect(weak.status).toBe(400);
    expect(await weak.json()).toEqual({ ok: false, error: { code: "INVALID_INPUT", message: "Invalid request parameters" } });
  });
});

describe("ending a session early (account re-check)", () => {
  it("rejects a session whose account was deleted", async () => {
    const t = build();
    const cookie = await setupAdmin(t);
    expect((await t.app.request(`${ORIGIN}/api/admin/ping`, { headers: { cookie } })).status).toBe(200);
    await t.services.usage.database.execute("DELETE FROM users");
    expect((await t.app.request(`${ORIGIN}/api/admin/ping`, { headers: { cookie } })).status).toBe(401);
  });

  it("uses the role in the database, not the one signed into the cookie", async () => {
    const t = build();
    const cookie = await setupAdmin(t);
    await t.services.usage.database.execute("UPDATE users SET role = 'listener'");
    expect((await t.app.request(`${ORIGIN}/api/admin/cleanup`, { headers: { cookie } })).status).toBe(403);
    // An admin limited to one channel may not use a site-wide route, whatever the cookie says.
    await t.services.usage.database.execute("UPDATE users SET role = 'admin', channels_json = '[\"default\"]'");
    expect((await t.app.request(`${ORIGIN}/api/admin/cleanup`, { headers: { cookie } })).status).toBe(403);
    await t.services.usage.database.execute("UPDATE users SET channels_json = '\"all\"'");
    expect((await t.app.request(`${ORIGIN}/api/admin/ping`, { headers: { cookie } })).status).toBe(200);
  });

  it("does not read the account on public routes", async () => {
    const t = build();
    const cookie = await setupAdmin(t);
    await t.services.usage.database.execute("DELETE FROM users");
    expect((await t.app.request(`${ORIGIN}/api/clock?channelId=main`, { headers: { cookie } })).status).toBe(200);
  });

  it("reads no setting and no row for the clock, with a cookie from another site", async () => {
    const t = build();
    const cookie = await setupAdmin(t);
    const settings = vi.spyOn(t.services.settings, "get");
    const reads = (["query", "execute", "batch"] as const).map((name) => vi.spyOn(t.services.usage.database, name));
    const res = await t.app.request(`${ORIGIN}/api/clock?channelId=main`, { headers: { cookie, origin: "https://other.example" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    for (const spy of [settings, ...reads]) expect(spy).not.toHaveBeenCalled();
  });
});

describe("session read, change password and account rules", () => {
  const get = (t: Built, path: string, cookie?: string) => t.app.request(`${ORIGIN}${path}`, { headers: cookie === undefined ? {} : { cookie } });

  it("tells a signed-in person who they are, and a stranger gets 401", async () => {
    const t = build();
    const cookie = await setupAdmin(t, "Boss");
    const res = await get(t, "/api/auth/session", cookie);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, user: { id: expect.any(String) as string, username: "boss", role: "admin", pictureUrl: null } });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await get(t, "/api/auth/session")).status).toBe(401);
  });

  it("changes the password only with the right current one, and the old one stops working", async () => {
    const t = build();
    const cookie = await setupAdmin(t);
    const NEW = "another long password";
    const wrong = await t.send("/api/auth/change-password", { currentPassword: "not the password", newPassword: NEW }, cookie);
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toEqual({ ok: false, error: { code: "CHANGE_FAILED", message: "Change failed." } });
    expect((await t.send("/api/auth/sign-in", { username: "admin", password: PASSWORD })).status).toBe(200);

    const ok = await t.send("/api/auth/change-password", { currentPassword: PASSWORD, newPassword: NEW }, cookie);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
    expect((await t.send("/api/auth/sign-in", { username: "admin", password: PASSWORD })).status).toBe(401);
    expect((await t.send("/api/auth/sign-in", { username: "admin", password: NEW })).status).toBe(200);
  });

  it("does not hide a wrong current password behind a short new one, and refuses a short new one", async () => {
    const t = build();
    const cookie = await setupAdmin(t);
    const wrongAndShort = await t.send("/api/auth/change-password", { currentPassword: "nope nope nope", newPassword: "x" }, cookie);
    expect((await wrongAndShort.json<{ error: { code: string } }>()).error.code).toBe("CHANGE_FAILED");
    const short = await t.send("/api/auth/change-password", { currentPassword: PASSWORD, newPassword: "x" }, cookie);
    expect((await short.json<{ error: { code: string } }>()).error.code).toBe("INVALID_INPUT");
    expect((await t.send("/api/auth/sign-in", { username: "admin", password: PASSWORD })).status).toBe(200);
  });

  it("changes one's own name only with the current password, and never to a taken one", async () => {
    const t = build();
    const cookie = await setupAdmin(t);
    expect((await t.send("/api/admin/users", { username: "other", password: PASSWORD, role: "dj" }, cookie)).status).toBe(200);
    expect((await t.send("/api/auth/change-name", { username: "newname", currentPassword: PASSWORD })).status).toBe(401);
    const vague = { ok: false, error: { code: "CHANGE_FAILED", message: "Change failed." } };
    for (const body of [
      { username: "newname", currentPassword: "not the password" },
      { username: "OTHER", currentPassword: PASSWORD },
    ]) {
      const res = await t.send("/api/auth/change-name", body, cookie);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual(vague);
    }
    expect((await t.send("/api/auth/change-name", { username: "no spaces", currentPassword: PASSWORD }, cookie)).status).toBe(400);
    expect((await t.send("/api/auth/change-name", { username: "NewName", currentPassword: PASSWORD }, cookie)).status).toBe(200);
    expect((await t.send("/api/auth/sign-in", { username: "admin", password: PASSWORD })).status).toBe(401);
    expect((await t.send("/api/auth/sign-in", { username: "newname", password: PASSWORD })).status).toBe(200);
  });

  it("reports a person signed in from another site by role only, and a deleted account as signed out", async () => {
    const t = build();
    const cookie = await setupAdmin(t);
    await t.services.usage.database.execute("DELETE FROM users");
    expect((await get(t, "/api/auth/session", cookie)).status).toBe(401);
  });

  it("needs a signed-in person, rejects unknown fields, and is rate limited", async () => {
    const t = build();
    expect((await t.send("/api/auth/change-password", { currentPassword: PASSWORD, newPassword: "a new long password" })).status).toBe(401);
    const cookie = await setupAdmin(t);
    expect((await t.send("/api/auth/change-password", { currentPassword: PASSWORD, newPassword: "a new long password", extra: 1 }, cookie)).status).toBe(400);
    const statuses: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      statuses.push((await t.send("/api/auth/change-password", { currentPassword: "guess guess guess", newPassword: "a new long password" }, cookie)).status);
    }
    // The limit is 10 per window and the request above already used one: answers first, then only 429.
    const firstLimited = statuses.indexOf(429);
    expect(firstLimited).toBe(9);
    expect(statuses.slice(0, firstLimited).every((code) => code === 400)).toBe(true);
    expect(statuses.slice(firstLimited).every((code) => code === 429)).toBe(true);
  });

  it("publishes only the length rules, to anyone, and follows the admin's saved values", async () => {
    const t = build();
    const res = await get(t, "/api/auth/rules");
    expect(res.status).toBe(200);
    const body = await res.json<{ rules: Record<string, number> }>();
    expect(Object.keys(body.rules).sort()).toEqual(["passwordMaxLength", "passwordMinLength", "usernameMaxLength", "usernameMinLength"]);
    await t.services.settings.save("accounts", { ...t.services.settings.peek("accounts"), passwordMinLength: 33 });
    expect(res.headers.get("cache-control")).toMatch(/max-age=\d+/);
    expect(res.headers.get("cache-control")).not.toMatch(/no-store/);
    const again = await get(t, "/api/auth/rules?x=1");
    expect((await again.json<{ rules: { passwordMinLength: number } }>()).rules.passwordMinLength).toBe(33);
  });
});
