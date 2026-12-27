import { describe, expect, it } from "vitest";
import { SERVER_MODULES } from "../../modules/server";
import { permissionsForRole } from "../../platform/contracts";
import { applyMigrations } from "../../platform/db/migrator";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { moduleMigrations } from "../../worker/modules";
import { makeServices } from "./support/services";

const SESSION = "euno-session-secret-0123456789abcdef";
const SETUP = "my setup code";
const PASSWORD = "a long enough password";

function build(services = makeServices()) {
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: SESSION, SETUP_CODE: SETUP }));
  return (method: string, path: string, cookie?: string, body?: unknown) =>
    app.request(`https://euno.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...(cookie === undefined ? {} : { cookie }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
}
type Call = ReturnType<typeof build>;
const cookieOf = (res: Response): string => (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

/** An admin makes the account through the real route, and the new person signs in. */
async function as(call: Call, role: "manager" | "dj"): Promise<{ admin: string; person: string }> {
  const admin = cookieOf(await call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
  expect((await call("POST", "/api/admin/users", admin, { username: "person", password: PASSWORD, role })).status).toBe(200);
  const person = cookieOf(await call("POST", "/api/auth/sign-in", undefined, { username: "person", password: PASSWORD }));
  return { admin, person };
}

const MUSIC = ["/api/admin/library", "/api/admin/playlists", "/api/admin/schedule", "/api/admin/settings/library", "/api/admin/settings/prepare", "/api/admin/settings/playlists"];
const ADMIN_ONLY = ["/api/admin/users", "/api/admin/settings/station", "/api/admin/settings/storage", "/api/admin/settings-form", "/api/admin/audit", "/api/admin/storage"];

describe("Music manager", () => {
  it("has the studio, the Library and the schedule, and nothing of the admin's", () => {
    expect(permissionsForRole("manager")).toEqual(["radio:read", "library:write", "schedule:write", "studio:control"]);
  });

  it("may read the music pages and not the accounts or station settings", async () => {
    const call = build();
    const { person } = await as(call, "manager");
    // 403 is the role check; a route with nothing behind it in a test may answer otherwise, never 401 or 403.
    for (const path of MUSIC) expect([401, 403], path).not.toContain((await call("GET", path, person)).status);
    for (const path of ADMIN_ONLY) expect((await call("GET", path, person)).status, path).toBe(403);
  });

  it("may not change those settings, or delete songs for good", async () => {
    const call = build();
    const { person } = await as(call, "manager");
    // A body that passes the input check, so it is the role that refuses it.
    const { settings } = await (await call("GET", "/api/admin/settings/library", person)).json<{ settings: unknown }>();
    expect((await call("PUT", "/api/admin/settings/library", person, settings)).status).toBe(403);
    expect((await call("POST", "/api/admin/trash/delete", person, { ids: ["00000000-0000-0000-0000-000000000001"] })).status).toBe(403);
    expect((await call("POST", "/api/admin/users/role", person, { username: "person", role: "admin" })).status).toBe(403);
  });

  it("can be put on a show, and gets the names to choose from without the accounts", async () => {
    const call = build();
    const { person } = await as(call, "manager");
    const { people } = await (await call("GET", "/api/admin/schedule", person)).json<{ people: { id: string; username: string }[] }>();
    expect(people.map((p) => p.username)).toEqual(["admin", "person"]);
    const show = { title: "Mine", description: "", djIds: [people[1]!.id], startDate: "2030-03-04", startTime: "08:00", durationMinutes: 60, repeat: "none", untilDate: null, skipDates: [] };
    expect((await call("POST", "/api/admin/schedule/save", person, show)).status).toBe(200);
  });

  it("cannot list, make or delete upload access keys", async () => {
    const services = makeServices();
    await applyMigrations(services.usage.database, moduleMigrations(SERVER_MODULES));
    const call = build(services);
    const { admin, person } = await as(call, "manager");
    expect((await call("PUT", "/api/admin/settings/modules", admin, { enabled: ["importers"] })).status).toBe(200);
    expect((await call("GET", "/api/modules/importers/keys", admin)).status).toBe(200);
    expect((await call("GET", "/api/modules/importers/keys", person)).status).toBe(403);
    expect((await call("POST", "/api/modules/importers/keys", person, { name: "mine" })).status).toBe(403);
    expect((await call("POST", "/api/modules/importers/keys/delete", person, { id: "00000000-0000-0000-0000-000000000001" })).status).toBe(403);
  });

  it("leaves a DJ with the studio only", async () => {
    const call = build();
    const { person } = await as(call, "dj");
    for (const path of [...MUSIC, ...ADMIN_ONLY]) expect((await call("GET", path, person)).status, path).toBe(403);
  });
});
