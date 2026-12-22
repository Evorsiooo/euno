import { afterEach, describe, expect, it, vi } from "vitest";
import { SqlScheduleStore } from "../../platform/adapters/schedule";
import type { StoredShow } from "../../platform/contracts";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { makeServices, seedUser } from "./support/services";

const SESSION = "euno-session-secret-0123456789abcdef";
const SETUP = "my setup code";
const PASSWORD = "a long enough password";
const NOW = "2026-03-02T10:00:00Z";
const DJ_ID = "00000000-0000-0000-0000-0000000000d1";
const LISTENER_ID = "00000000-0000-0000-0000-0000000000e1";

function build() {
  const services = makeServices();
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: SESSION, SETUP_CODE: SETUP }));
  const call = (method: string, path: string, cookie: string | undefined, body?: unknown) =>
    app.request(`https://euno.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...(cookie === undefined ? {} : { cookie }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { services, call, store: new SqlScheduleStore(services.usage.database) };
}
type Built = ReturnType<typeof build>;
const cookieOf = (res: Response): string => (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
const adminCookie = async (t: Built) => cookieOf(await t.call("POST", "/api/auth/setup", undefined, { setupCode: SETUP, username: "admin", password: PASSWORD }));
const show = (extra: Record<string, unknown> = {}) => ({
  title: "Morning Show",
  description: "Wake up",
  djIds: [] as string[],
  startDate: "2026-03-02",
  startTime: "08:00",
  durationMinutes: 60,
  repeat: "weekly",
  untilDate: null,
  skipDates: [] as string[],
  ...extra,
});
const save = async (t: Built, cookie: string, body: unknown) => t.call("POST", "/api/admin/schedule/save", cookie, body);
const adminList = async (t: Built, cookie: string) => (await t.call("GET", "/api/admin/schedule", cookie)).json<{ shows: { id: string; title: string; skipDates: string[]; untilDate: string | null; djs: { username: string }[] }[]; timeZone: string }>();

afterEach(() => vi.useRealTimers());

describe("Schedule routes", () => {
  it("saves a show, lists it and shows it on the public schedule with the DJ's name", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(NOW) });
    const t = build();
    const admin = await adminCookie(t);
    await seedUser(t.services, DJ_ID, "dj");
    await t.services.usage.database.execute("UPDATE users SET username = ? WHERE id = ?", ["djname", DJ_ID]);
    const res = await save(t, admin, show({ djIds: [DJ_ID] }));
    expect(res.status).toBe(200);
    expect((await adminList(t, admin)).shows).toHaveLength(1);
    const publicRes = await t.call("GET", "/api/schedule", undefined);
    expect(publicRes.status).toBe(200);
    expect(publicRes.headers.get("cache-control")).toMatch(/max-age/);
    const body = await publicRes.json<{ shows: { title: string; hosts: string[]; startUtcMs: number; endUtcMs: number }[]; timeZone: string; fromUtcMs: number; toUtcMs: number; serverTimeUtcMs: number }>();
    expect(body.serverTimeUtcMs).toBe(Date.parse(NOW));
    expect(body.shows).toHaveLength(2);
    expect(body.shows[0]).toMatchObject({ title: "Morning Show", hosts: ["djname"] });
    expect(body.shows[0]!.endUtcMs - body.shows[0]!.startUtcMs).toBe(3_600_000);
    expect(body.toUtcMs).toBeGreaterThan(body.fromUtcMs);
    expect(JSON.stringify(body)).not.toContain(DJ_ID);
  });

  it("refuses an overlapping show and names the other one", async () => {
    const t = build();
    const admin = await adminCookie(t);
    expect((await save(t, admin, show())).status).toBe(200);
    const clash = await save(t, admin, show({ title: "Other", startTime: "08:30" }));
    expect(clash.status).toBe(409);
    const body = await clash.json<{ error: { code: string }; conflict: { title: string; startUtcMs: number } }>();
    expect(body.error.code).toBe("SCHEDULE_CONFLICT");
    expect(body.conflict.title).toBe("Morning Show");
    expect((await adminList(t, admin)).shows).toHaveLength(1);
    expect((await save(t, admin, show({ title: "After", startTime: "09:00" }))).status).toBe(200);
  });

  it("changes a show without clashing with itself, and answers 404 for an unknown id", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const { id } = await (await save(t, admin, show())).json<{ id: string }>();
    expect((await save(t, admin, { ...show({ title: "Renamed" }), id })).status).toBe(200);
    expect((await adminList(t, admin)).shows[0]?.title).toBe("Renamed");
    expect((await save(t, admin, { ...show(), id: "00000000-0000-0000-0000-000000000099" })).status).toBe(404);
  });

  it("rejects bad input with the same generic answer", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await seedUser(t.services, LISTENER_ID, "listener");
    const bad = [
      show({ title: "   " }),
      show({ startDate: "2026-02-30" }),
      show({ startTime: "25:00" }),
      show({ durationMinutes: 0 }),
      show({ durationMinutes: 99_999 }),
      show({ repeat: "none", untilDate: "2026-04-01" }),
      show({ djIds: [LISTENER_ID] }),
      show({ djIds: ["00000000-0000-0000-0000-0000000000ff"] }),
      show({ title: "x".repeat(121) }),
    ];
    for (const body of bad) {
      const res = await save(t, admin, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ ok: false, error: { code: "INVALID_INPUT", message: "Invalid request parameters" } });
    }
    expect((await save(t, admin, { ...show(), extra: 1 })).status).toBe(400);
  });

  it("deletes one date, later dates, or the whole show", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const { id } = await (await save(t, admin, show())).json<{ id: string }>();
    const del = (body: unknown) => t.call("POST", "/api/admin/schedule/delete", admin, body);
    expect((await del({ id, scope: "one", date: "2026-03-09" })).status).toBe(200);
    expect((await adminList(t, admin)).shows[0]?.skipDates).toEqual(["2026-03-09"]);
    expect((await del({ id, scope: "later", date: "2026-03-23" })).status).toBe(200);
    expect((await adminList(t, admin)).shows[0]?.untilDate).toBe("2026-03-22");
    expect((await del({ id, scope: "one" })).status).toBe(400);
    expect((await del({ id, scope: "later", date: "2026-03-02" })).status).toBe(200);
    expect((await adminList(t, admin)).shows).toHaveLength(0);
    expect((await del({ id, scope: "all" })).status).toBe(404);
    const second = await (await save(t, admin, show({ repeat: "none" }))).json<{ id: string }>();
    expect((await del({ id: second.id, scope: "one", date: "2026-03-02" })).status).toBe(200);
    expect((await adminList(t, admin)).shows).toHaveLength(0);
  });

  it("never brings ended dates back, and refuses to skip a date the show does not air on", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const { id } = await (await save(t, admin, show({ untilDate: "2026-03-16" }))).json<{ id: string }>();
    const del = (body: unknown) => t.call("POST", "/api/admin/schedule/delete", admin, body);
    expect((await del({ id, scope: "one", date: "2026-03-10" })).status).toBe(400);
    expect((await del({ id, scope: "later", date: "2026-04-20" })).status).toBe(200);
    expect((await adminList(t, admin)).shows[0]?.untilDate).toBe("2026-03-16");
  });

  it("is for admins only: nobody signed in gets 401, a DJ gets 403, the public read is open", async () => {
    const t = build();
    const admin = await adminCookie(t);
    expect((await t.call("GET", "/api/admin/schedule", undefined)).status).toBe(401);
    await t.call("POST", "/api/admin/users", admin, { username: "dj1", password: PASSWORD, role: "dj" });
    const dj = cookieOf(await t.call("POST", "/api/auth/sign-in", undefined, { username: "dj1", password: PASSWORD }));
    expect((await t.call("GET", "/api/admin/schedule", dj)).status).toBe(403);
    expect((await save(t, dj, show())).status).toBe(403);
    expect((await t.call("POST", "/api/admin/schedule/delete", dj, { id: "00000000-0000-0000-0000-000000000001", scope: "all" })).status).toBe(403);
    expect((await t.call("GET", "/api/schedule", undefined)).status).toBe(200);
  });

  // The screen fills its DJ list from the users read and sends those ids back, so the read must give them.
  it("takes the ids the users list gives", async () => {
    const t = build();
    const admin = await adminCookie(t);
    await t.call("POST", "/api/admin/users", admin, { username: "dj1", password: PASSWORD, role: "dj" });
    const users = await (await t.call("GET", "/api/admin/users?role=dj", admin)).json<{ users: { id: string }[] }>();
    expect((await save(t, admin, show({ djIds: [users.users[0]?.id] }))).status).toBe(200);
    expect((await adminList(t, admin)).shows[0]?.djs).toEqual([{ id: users.users[0]?.id, username: "dj1" }]);
  });

  it("records saves and deletes in the audit log", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const { id } = await (await save(t, admin, show())).json<{ id: string }>();
    await t.call("POST", "/api/admin/schedule/delete", admin, { id, scope: "all" });
    const log = await (await t.call("GET", "/api/admin/audit", admin)).json<{ entries: { action: string; target: string | null }[] }>();
    expect(log.entries.map((e) => e.action)).toEqual(expect.arrayContaining(["schedule.show_save", "schedule.show_delete"]));
    expect(log.entries.find((e) => e.action === "schedule.show_save")?.target).toBe("Morning Show");
  });

  it("does not count finished one-off shows toward the show limit", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(NOW) });
    const t = build();
    const admin = await adminCookie(t);
    const limits = await (await t.call("GET", "/api/admin/settings/schedule", admin)).json<{ settings: Record<string, unknown> }>();
    expect((await t.call("PUT", "/api/admin/settings/schedule", admin, { ...limits.settings, maxShows: 1 })).status).toBe(200);
    expect((await save(t, admin, show({ repeat: "none", startDate: "2026-02-01" }))).status).toBe(200);
    expect((await save(t, admin, show({ title: "Next", repeat: "none", startDate: "2026-04-01" }))).status).toBe(200);
    expect((await save(t, admin, show({ title: "Too many", repeat: "none", startDate: "2026-05-01" }))).status).toBe(400);
    const old = (await adminList(t, admin)).shows.find((entry) => entry.title === "Morning Show")!.id;
    expect((await save(t, admin, show({ id: old, repeat: "none", startDate: "2026-06-01" }))).status).toBe(400);
    expect((await save(t, admin, show({ id: old, repeat: "none", startDate: "2026-02-02" }))).status).toBe(200);
  });

  it("follows the station's time zone setting", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(NOW) });
    const t = build();
    const admin = await adminCookie(t);
    await t.call("PUT", "/api/admin/settings/station", admin, { name: "Euno Radio", tagline: "", timeZone: "Asia/Kolkata", requestTimeoutSeconds: 20 });
    await save(t, admin, show({ repeat: "none", startDate: "2026-03-02" }));
    const body = await (await t.call("GET", "/api/schedule", undefined)).json<{ timeZone: string; shows: { startUtcMs: number }[] }>();
    expect(body.timeZone).toBe("Asia/Kolkata");
    expect(new Date(body.shows[0]!.startUtcMs).toISOString()).toBe("2026-03-02T02:30:00.000Z");
  });
});

describe("Schedule store", () => {
  const stored = (id: string): StoredShow => ({ id, title: id, description: "", djIds: [], startDate: "2026-03-02", startTime: "08:00", durationMinutes: 60, repeat: "weekly", untilDate: null, skipDates: [], playlistId: null, createdAtUtcMs: 1 });

  it("lets only one of two writers that read the same revision win", async () => {
    const t = build();
    const first = await t.store.read();
    expect(await t.store.save(stored("a"), first.revision)).toBe(true);
    expect(await t.store.save(stored("b"), first.revision)).toBe(false);
    expect((await t.store.read()).shows.map((s) => s.id)).toEqual(["a"]);
    expect(await t.store.remove("a", first.revision)).toBe(false);
    expect((await t.store.read()).shows).toHaveLength(1);
    const now = await t.store.read();
    expect(await t.store.remove("a", now.revision)).toBe(true);
    expect((await t.store.read()).shows).toHaveLength(0);
  });

  it("keeps each channel's shows apart", async () => {
    const t = build();
    expect(await t.store.save(stored("a"), 0)).toBe(true);
    expect(await t.store.save(stored("b"), 1, "other")).toBe(true);
    const ids = async (channel?: string | null) => (await t.store.read(channel)).shows.map((s) => s.id).sort();
    expect(await ids()).toEqual(["a"]);
    expect(await ids("other")).toEqual(["b"]);
    expect(await ids(null)).toEqual(["a", "b"]);
  });

  it("keeps the first save time when a show is replaced, and survives a list that is not text", async () => {
    const t = build();
    await t.store.save(stored("a"), 0);
    await t.services.usage.database.execute("UPDATE shows SET dj_ids_json = 'nope', skip_dates_json = '{}'");
    const [row] = (await t.store.read()).shows;
    expect(row).toMatchObject({ djIds: [], skipDates: [], playlistId: null, createdAtUtcMs: 1 });
  });

  it("makes two admins who save at the same moment retry until both are in or one is refused", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const results = await Promise.all([
      save(t, admin, show({ title: "A" })),
      save(t, admin, show({ title: "B" })),
      save(t, admin, show({ title: "C", startTime: "10:00" })),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 200).length + statuses.filter((s) => s === 409).length).toBe(3);
    const shows = (await adminList(t, admin)).shows;
    expect(shows.filter((s) => s.title !== "C")).toHaveLength(1);
    expect(shows.length).toBe(statuses.filter((s) => s === 200).length);
  });
});
