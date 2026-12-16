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
  return { call };
}
const cookieOf = (res: Response): string => (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
const GOOD = { name: "Radio Test", tagline: "Music all day", timeZone: "Europe/Paris", requestTimeoutSeconds: 20 };

describe("station settings (name, tagline, time zone, request time limit)", () => {
  it("starts from the seed values, shown to anyone through the public read", async () => {
    const t = build();
    const res = await t.call("GET", "/api/station-settings", undefined);
    const body = await res.json<{ settings: { station: typeof GOOD } }>();
    expect(body.settings.station).toEqual({ name: "Your station", tagline: "", timeZone: "UTC", requestTimeoutSeconds: 15 });
  });

  it("saves for an admin, trims the text and shows the new values in the public read", async () => {
    const t = build();
    const admin = cookieOf(await t.call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
    expect((await t.call("PUT", "/api/admin/settings/station", admin, { ...GOOD, name: "  Radio Test  " })).status).toBe(200);
    const read = await (await t.call("GET", "/api/admin/settings/station", admin)).json<{ settings: typeof GOOD }>();
    expect(read.settings).toEqual(GOOD);
    const pub = await (await t.call("GET", "/api/station-settings", undefined)).json<{ settings: { station: typeof GOOD } }>();
    expect(pub.settings.station).toEqual(GOOD);
  });

  it("refuses an empty name, a long tagline, an unknown time zone and a time limit outside its bounds", async () => {
    const t = build();
    const admin = cookieOf(await t.call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
    const bad: Record<string, unknown>[] = [
      { ...GOOD, name: "   " },
      { ...GOOD, name: "x".repeat(81) },
      { ...GOOD, tagline: "x".repeat(161) },
      { ...GOOD, timeZone: "Mars/Olympus" },
      { ...GOOD, timeZone: "" },
      { ...GOOD, requestTimeoutSeconds: 0 },
      { ...GOOD, requestTimeoutSeconds: 121 },
      { ...GOOD, requestTimeoutSeconds: 1.5 },
      { ...GOOD, extra: true },
    ];
    for (const body of bad) expect((await t.call("PUT", "/api/admin/settings/station", admin, body)).status).toBe(400);
    expect((await t.call("PUT", "/api/admin/settings/station", admin, { ...GOOD, name: "x".repeat(80), tagline: "" })).status).toBe(200);
    for (const ok of [{ tagline: "y".repeat(160) }, { requestTimeoutSeconds: 1 }, { requestTimeoutSeconds: 120 }, { name: "x" }]) {
      expect((await t.call("PUT", "/api/admin/settings/station", admin, { ...GOOD, ...ok })).status).toBe(200);
    }
    expect((await t.call("PUT", "/api/admin/settings/station", admin, { ...GOOD, timeZone: "Europe/Paris".padEnd(65, "x") })).status).toBe(400);
  });

  it("is saved by site-wide admins only, and the save is in the audit log", async () => {
    const t = build();
    const admin = cookieOf(await t.call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
    await t.call("POST", "/api/admin/users", admin, { username: "anna", password: PASSWORD, role: "dj" });
    const dj = cookieOf(await t.call("POST", "/api/auth/sign-in", undefined, { username: "anna", password: PASSWORD }));
    expect((await t.call("PUT", "/api/admin/settings/station", undefined, GOOD)).status).toBe(401);
    expect((await t.call("PUT", "/api/admin/settings/station", dj, GOOD)).status).toBe(403);
    await t.call("PUT", "/api/admin/settings/station", admin, GOOD);
    const log = await (await t.call("GET", "/api/admin/audit", admin)).json<{ entries: { action: string; target: string }[] }>();
    expect(log.entries[0]).toMatchObject({ action: "settings.save", target: "station" });
  });
});
