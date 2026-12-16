import { describe, expect, it } from "vitest";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { makeServices } from "./support/services";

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
const adminCookie = async (t: Built) =>
  cookieOf(await t.call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));

interface Page {
  entries: { atUtcMs: number; actor: string; actorKind: string; action: string; target: string | null }[];
  next: string | null;
}
const read = async (t: Built, cookie: string, query = ""): Promise<Page> => (await t.call("GET", `/api/admin/audit${query}`, cookie)).json<Page>();

describe("audit log routes", () => {
  it("records each admin change with who did it, and nothing else about the change", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.call("POST", "/api/admin/users", admin, { username: "anna", password: PASSWORD, role: "dj" });
    await t.call("POST", "/api/admin/users/role", admin, { username: "anna", role: "listener" });
    await t.call("POST", "/api/admin/accounts/reset-code", admin, { username: "anna" });
    await t.call("POST", "/api/admin/users/delete", admin, { username: "anna" });
    await t.call("PUT", "/api/admin/settings/audit", admin, { retentionDays: 90, listPageSize: 50 });
    await t.call("POST", "/api/auth/change-password", admin, { currentPassword: PASSWORD, newPassword: "another long password" });
    const page = await read(t, admin);
    expect(page.entries.map((e) => [e.action, e.target])).toEqual([
      ["account.password_changed", null],
      ["settings.save", "audit"],
      ["account.delete", "anna"],
      ["account.reset_code_issued", "anna"],
      ["account.role_change", "anna → listener"],
      ["account.create", "anna"],
    ]);
    expect(page.entries.every((e) => e.actor === "admin" && e.actorKind === "user")).toBe(true);
    const text = JSON.stringify(page);
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toMatch(/another long|"id"|userId/);
  });

  it("writes the name as the account holds it, and finds a person whatever the capitals", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.call("POST", "/api/admin/users", admin, { username: " Anna ", password: PASSWORD, role: "dj" });
    await t.call("POST", "/api/admin/accounts/reset-code", admin, { username: "ANNA" });
    expect((await read(t, admin)).entries.map((e) => e.target)).toEqual(["anna", "anna"]);
    expect((await read(t, admin, "?actor=ADMIN")).entries).toHaveLength(2);
  });

  it("records nothing for a refused or failed change", async () => {
    const t = build();
    const admin = await adminCookie(t);
    expect((await t.call("POST", "/api/admin/users/delete", admin, { username: "admin" })).status).toBe(409);
    expect((await t.call("POST", "/api/admin/users", admin, { username: "x y", password: PASSWORD, role: "dj" })).status).toBe(400);
    expect((await t.call("POST", "/api/auth/change-password", admin, { currentPassword: "wrong wrong wrong", newPassword: "another long password" })).status).toBe(400);
    expect((await read(t, admin)).entries).toEqual([]);
  });

  it("is for site-wide admins only, never cached, and needs a sign-in", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.call("POST", "/api/admin/users", admin, { username: "anna", password: PASSWORD, role: "dj" });
    const dj = cookieOf(await t.call("POST", "/api/auth/sign-in", undefined, { username: "anna", password: PASSWORD }));
    expect((await t.call("GET", "/api/admin/audit", dj)).status).toBe(403);
    expect((await t.call("GET", "/api/admin/audit", undefined)).status).toBe(401);
    expect((await t.call("GET", "/api/admin/audit", admin)).headers.get("cache-control")).toBe("no-store");
  });

  it("pages newest first by a continue marker, and filters by person and time", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.services.settings.save("audit", { retentionDays: 180, listPageSize: 2 });
    for (const name of ["aa1", "bb2", "cc3"]) await t.call("POST", "/api/admin/users", admin, { username: name, password: PASSWORD, role: "dj" });
    const first = await read(t, admin);
    expect(first.entries.map((e) => e.target)).toEqual(["cc3", "bb2"]);
    expect(first.next).not.toBeNull();
    const second = await read(t, admin, `?before=${first.next}`);
    expect(second.entries.map((e) => e.target)).toEqual(["aa1"]);
    expect(second.next).toBeNull();
    expect((await read(t, admin, "?actor=nobody")).entries).toEqual([]);
    expect((await read(t, admin, "?actor=admin")).entries).toHaveLength(2);
    expect((await read(t, admin, "?from=99999999999999")).entries).toEqual([]);
    expect((await read(t, admin, "?to=1")).entries).toEqual([]);
    for (const bad of ["?before=abc", "?from=x", "?actor=", "?from=-1"]) {
      expect((await t.call("GET", `/api/admin/audit${bad}`, admin)).status).toBe(400);
    }
  });

  it("removes entries older than the retention time when the next one is written", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.services.usage.database.execute(
      "INSERT INTO audit_log (at_utc_ms, actor_id, actor_name, actor_kind, action, target) VALUES (?, NULL, 'old', 'user', 'cleanup.save', NULL)",
      [Date.now() - 400 * 86_400_000],
    );
    expect((await t.call("PUT", "/api/admin/settings/audit", admin, { retentionDays: 180, listPageSize: 50 })).status).toBe(200);
    const actors = (await read(t, admin)).entries.map((e) => e.actor);
    expect(actors).toEqual(["admin"]);
  });
});
