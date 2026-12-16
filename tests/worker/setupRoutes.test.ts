import { describe, expect, it } from "vitest";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { makeServices } from "./support/services";

const SESSION = "euno-session-secret-0123456789abcdef";
const SETUP = "my setup code";
const PASSWORD = "a long enough password";

function build() {
  const services = makeServices();
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: SESSION, SETUP_CODE: SETUP }));
  const call = (method: string, path: string, cookie: string | undefined, body?: unknown) =>
    app.request(`https://euno.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...(cookie === undefined ? {} : { cookie }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { services, call };
}
const cookieOf = (res: Response): string => (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
type Items = { items: { id: string; done: boolean }[] };

describe("setup checklist route", () => {
  it("lists the steps in order and re-checks them from real data", async () => {
    const t = build();
    const admin = cookieOf(await t.call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
    const first = await (await t.call("GET", "/api/admin/setup", admin)).json<Items>();
    expect(first.items).toEqual([{ id: "admin", done: true }, { id: "limits", done: false }]);
    const preset = (await (await t.call("GET", "/api/admin/usage", admin)).json<{ presets: { id: string }[] }>()).presets[0];
    expect((await t.call("POST", "/api/admin/usage/preset", admin, { presetId: preset?.id })).status).toBe(200);
    const after = await (await t.call("GET", "/api/admin/setup", admin)).json<Items>();
    expect(after.items.find((i) => i.id === "limits")?.done).toBe(true);
  });

  it("counts saved usage settings as a choice too", async () => {
    const t = build();
    const admin = cookieOf(await t.call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
    const settings = { limitsEnabled: false, protectionEnabled: false, cacheSeconds: 60, flushIntervalSeconds: 60 };
    expect((await t.call("PUT", "/api/admin/usage", admin, { settings })).status).toBe(200);
    const after = await (await t.call("GET", "/api/admin/setup", admin)).json<Items>();
    expect(after.items.find((i) => i.id === "limits")?.done).toBe(true);
  });

  it("is for site-wide admins only and never cached", async () => {
    const t = build();
    const admin = cookieOf(await t.call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
    await t.call("POST", "/api/admin/users", admin, { username: "anna", password: PASSWORD, role: "dj" });
    const dj = cookieOf(await t.call("POST", "/api/auth/sign-in", undefined, { username: "anna", password: PASSWORD }));
    expect((await t.call("GET", "/api/admin/setup", undefined)).status).toBe(401);
    expect((await t.call("GET", "/api/admin/setup", dj)).status).toBe(403);
    expect((await t.call("GET", "/api/admin/setup", admin)).headers.get("cache-control")).toBe("no-store");
  });
});
