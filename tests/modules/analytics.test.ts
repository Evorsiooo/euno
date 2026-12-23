import { afterEach, describe, expect, it, vi } from "vitest";
import { analyticsClientModule } from "../../modules/analytics/ui";
import { startListening } from "../../modules/analytics/ui/listening";
import { figuresOf, hoursText, nowOf, placeText } from "../../modules/analytics/ui/parse";
import { areaOf, offsetHours } from "../../modules/analytics/areas";
import { analyticsServerModule } from "../../modules/analytics/server";
import { analyticsSettings } from "../../modules/analytics/server/settings";
import { listeningNow, points, recordBeat, report } from "../../modules/analytics/server/store";
import { applyMigrations } from "../../platform/db/migrator";
import { createApp } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { moduleContext, moduleMigrations } from "../../worker/modules";
import { makeServices } from "../worker/support/services";

const ORIGIN = "https://euno.test";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const paris = { area: "Europe", offsetHours: 1 };

async function database() {
  const services = makeServices();
  await applyMigrations(services.usage.database, moduleMigrations([analyticsServerModule]));
  return { services, db: services.usage.database };
}

describe("listener counts", () => {
  it("adds up hours, the busiest period and regions from signals alone", async () => {
    const { db } = await database();
    const now = 100 * DAY;
    const beat = (at: number, place = paris) => recordBeat(db, { channelId: "default", ...place, periodSeconds: 600 }, at, 90);
    await beat(now - 2 * HOUR);
    await beat(now - 2 * HOUR, { area: "America", offsetHours: -5 });
    await beat(now - 2 * HOUR, { area: "America", offsetHours: -5 });
    await beat(now - HOUR);
    const figures = await report(db, "default", 1, now);
    expect(figures).toMatchObject({ peak: 3, peakAtUtcMs: now - 2 * HOUR, hours: 4 / 6 });
    expect(figures.regions).toEqual([
      { area: "America", offsetHours: -5, hours: 2 / 6 },
      { area: "Europe", offsetHours: 1, hours: 2 / 6 },
    ]);
    expect(await points(db, "default", now - HOUR, now)).toEqual([{ startUtcMs: now - HOUR, seconds: 600, listeners: 1 }]);
  });

  it("counts who is listening now over the last period, across its boundary", async () => {
    const { db } = await database();
    const start = 100 * DAY;
    for (let i = 0; i < 4; i += 1) await recordBeat(db, { channelId: "default", ...paris, periodSeconds: 600 }, start - 1_000, 90);
    expect(await listeningNow(db, "default", 600, start)).toBe(4);
    expect(await listeningNow(db, "default", 600, start + 300_000)).toBe(2);
    expect(await listeningNow(db, "default", 600, start + 600_000)).toBe(0);
  });

  it("forgets counts older than it is told to keep them", async () => {
    const { db } = await database();
    const beat = (at: number) => recordBeat(db, { channelId: "default", ...paris, periodSeconds: 600 }, at, 2);
    await beat(10 * DAY);
    await beat(13 * DAY);
    expect((await points(db, "default", 0, 20 * DAY)).map((p) => p.startUtcMs)).toEqual([13 * DAY]);
  });
});

async function station() {
  const { services, db } = await database();
  const app = createApp(services, parseAppConfig({ SESSION_SECRET: "euno-session-secret-0123456789abcdef" }), [analyticsServerModule]);
  const say = (body: unknown) =>
    app.request(`${ORIGIN}/api/modules/analytics/listening`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) });
  const rows = async () => (await db.query<{ n: number }>("SELECT COALESCE(SUM(beats), 0) AS n FROM analytics_beats")).rows[0]?.n;
  await services.settings.save("modules", { enabled: ["analytics"] });
  return { services, app, say, rows };
}

describe("the analytics routes", () => {
  it("counts a signal, keeps nothing else about the sender, and gives the report only to admins", async () => {
    const t = await station();
    const reply = await t.say(paris);
    expect(await reply.json()).toEqual({ ok: true, seconds: 300 });
    expect((await t.say({ area: "Mars", offsetHours: 1 })).status).toBe(400);
    expect(await t.rows()).toBe(1);
    const columns = await t.services.usage.database.query<{ name: string }>("SELECT name FROM pragma_table_info('analytics_beats')");
    expect(columns.rows.map((c) => c.name)).toEqual(["channel_id", "start_ms", "seconds", "area", "offset_hours", "beats"]);
    expect((await t.app.request(`${ORIGIN}/api/modules/analytics/report?days=1`)).status).toBe(401);
    expect((await t.app.request(`${ORIGIN}/api/modules/analytics/now`)).status).toBe(401);
  });

  it("says how often to signal, from the saved setting", async () => {
    const t = await station();
    await t.services.settings.write(analyticsSettings, { ...analyticsSettings.defaults, beatSeconds: 60 });
    const reply = await t.app.request(`${ORIGIN}/api/modules/analytics/period`);
    expect(await reply.json()).toEqual({ ok: true, seconds: 60 });
    expect(reply.headers.get("cache-control")).toBe("public, max-age=60");
  });

  it("offers its figures to other modules only while on", async () => {
    const t = await station();
    const context = moduleContext(t.services, [analyticsServerModule]);
    expect((await context.signals()).audience).toBeDefined();
    await t.services.settings.save("modules", { enabled: [] });
    expect((await context.signals()).audience).toBeUndefined();
  });
});

describe("the browser side", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("signals once per period while sound comes out, and stops when told", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", async (_input: string, init?: RequestInit) => {
      if (init?.method === "POST") posts.push(JSON.parse(init.body as string));
      return Response.json({ ok: true, seconds: 100 });
    });
    let heard = true;
    const stop = startListening(() => heard);
    await vi.advanceTimersByTimeAsync(49_000);
    expect(posts).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(posts).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(100_000);
    expect(posts).toHaveLength(2);
    heard = false;
    await vi.advanceTimersByTimeAsync(100_000);
    expect(posts).toHaveLength(2);
    stop();
    heard = true;
    await vi.advanceTimersByTimeAsync(500_000);
    expect(posts).toHaveLength(2);
    expect(Object.keys(posts[0] as object).sort()).toEqual(["area", "offsetHours"]);
  });

  it("reads figures and words them plainly", () => {
    expect(figuresOf({ peak: 2, hours: 3, peakAtUtcMs: null, regions: [{ area: "Asia", offsetHours: 9, hours: 1 }, { area: 3 }] })?.regions).toHaveLength(1);
    expect(figuresOf({ peak: 1 })).toBeNull();
    expect(nowOf({ now: 3, refreshSeconds: 60 })).toEqual({ now: 3, refreshSeconds: 60 });
    expect(nowOf({ now: 3, refreshSeconds: 0 })).toBeNull();
    expect([hoursText(0.333), hoursText(12.4)]).toEqual(["0.3", "12"]);
    expect([placeText({ area: "Europe", offsetHours: 1, hours: 0 }), placeText({ area: "Other", offsetHours: 0, hours: 0 }), placeText({ area: "America", offsetHours: -5, hours: 0 })]).toEqual([
      "Europe (UTC+1)",
      "Elsewhere (UTC)",
      "America (UTC−5)",
    ]);
    expect([areaOf("Europe/Paris"), areaOf("Etc/UTC"), offsetHours(-60), offsetHours(300), offsetHours(-900)]).toEqual(["Europe", "Other", 1, -5, 14]);
  });

  it("has a part for its slot and a listening signal", async () => {
    expect(await analyticsClientModule.components["report"]?.()).toBeTypeOf("function");
    expect(await analyticsClientModule.listening?.()).toBe(startListening);
  });
});
