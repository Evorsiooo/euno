import { afterEach, describe, expect, it, vi } from "vitest";
import { SqlScheduleStore } from "../../platform/adapters/schedule";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { makeServices } from "./support/services";

const SESSION = "euno-session-secret-0123456789abcdef";
const SETUP = "my setup code";
const PASSWORD = "a long enough password";
const at = (time: string) => Date.parse(`2026-03-02T${time}:00Z`);
const cookieOf = (res: Response): string => (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

async function station(time: string) {
  vi.useFakeTimers({ toFake: ["Date"], now: at(time) });
  const services = makeServices();
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: SESSION, SETUP_CODE: SETUP }));
  const call = (method: string, path: string, cookie?: string, body?: unknown) =>
    app.request(`https://euno.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...(cookie === undefined ? {} : { cookie }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const admin = cookieOf(await call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
  expect((await call("POST", "/api/admin/users", admin, { username: "ada", password: PASSWORD, role: "dj" })).status).toBe(200);
  const dj = cookieOf(await call("POST", "/api/auth/sign-in", undefined, { username: "ada", password: PASSWORD }));
  const id = (await services.usage.database.query<{ id: string }>("SELECT id FROM users WHERE username = 'ada'")).rows[0]!.id;
  const store = new SqlScheduleStore(services.usage.database);
  const show = { id: "noon", title: "Noon", description: "", djIds: [id], startDate: "2026-03-02", startTime: "12:00", durationMinutes: 60, repeat: "none" as const, untilDate: null, skipDates: [], playlistId: null, createdAtUtcMs: 0 };
  expect(await store.save(show, (await store.read()).revision)).toBe(true);
  const lease = (path: "acquire" | "renew", cookie: string) => call("POST", `/api/studio/lease/${path}`, cookie, { channelId: "default", ttlSeconds: 30 });
  return { call, admin, dj, lease, services };
}

afterEach(() => vi.useRealTimers());

describe("studio time slots", () => {
  it("refuses a DJ outside their slot and says when it is, and never an admin", async () => {
    const t = await station("11:00");
    const refused = await t.lease("acquire", t.dj);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: { code: "NOT_SCHEDULED" } });
    expect(await (await t.call("GET", "/api/studio/slot?channelId=default", t.dj)).json()).toMatchObject({ open: false, anyTime: false, slot: { title: "Noon", startUtcMs: at("12:00") } });
    expect((await t.lease("acquire", t.admin)).status).toBe(200);
  });

  it("lets them on 15 minutes early and ends the show 15 minutes after", async () => {
    const t = await station("11:45");
    expect((await t.lease("acquire", t.dj)).status).toBe(200);
    vi.setSystemTime(at("13:14"));
    expect((await t.lease("acquire", t.dj)).status).toBe(200);
    vi.setSystemTime(at("13:15"));
    expect((await t.lease("renew", t.dj)).status).toBe(403);
    expect(await t.services.coordinator.getLease("default")).toBeNull();
  });

  it("gives no lease that runs past the slot", async () => {
    const t = await station("12:00");
    vi.setSystemTime(at("13:15") - 10_000);
    const answer = await (await t.lease("acquire", t.dj)).json<{ ttlSeconds: number; lease: { expiresAtUtcMs: number } }>();
    expect(answer.ttlSeconds).toBe(10);
    expect(answer.lease.expiresAtUtcMs).toBeLessThanOrEqual(at("13:15"));
    // Under a second left: the lease still reaches the end, so the next renewal is told the time is up, not that the show was lost.
    vi.setSystemTime(at("13:15") - 500);
    expect((await (await t.lease("acquire", t.dj)).json<{ ttlSeconds: number }>()).ttlSeconds).toBe(1);
    vi.setSystemTime(at("13:15") + 500);
    expect((await t.lease("renew", t.dj)).status).toBe(403);
  });

  it("needs a signed-in DJ to read the slot, and the show's own host to invite a co-host", async () => {
    const t = await station("12:00");
    expect((await t.call("GET", "/api/studio/slot?channelId=default")).status).toBe(401);
    expect((await t.call("POST", "/api/studio/cohosts/invite", undefined, { channelId: "default", username: "ada" })).status).toBe(401);
    expect((await t.call("POST", "/api/studio/cohosts/invite", t.dj, { channelId: "default", username: "admin" })).status).toBe(409);
  });
});
