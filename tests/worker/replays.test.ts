import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SqlPlayHistoryStore } from "../../platform/adapters/history";
import { SqlScheduleStore } from "../../platform/adapters/schedule";
import { makePrincipal, type SessionPrincipal } from "../../platform/contracts";
import { createRuntimeDeps } from "../../worker/app";
import { parseAppConfig } from "../../worker/config";
import { registerRoutes } from "../../worker/http/defineRoute";
import { createReplays } from "../../worker/replays";
import { createApiRoutes } from "../../worker/routes";
import { makeServices } from "./support/services";

const T0 = 1_700_000_000_000;

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: T0 }));
afterEach(() => vi.useRealTimers());

const who = (userId: string, role: SessionPrincipal["role"]): SessionPrincipal =>
  makePrincipal({ userId, role, channels: { kind: "all" }, issuedAtUtcMs: T0, expiresAtUtcMs: T0 + 3_600_000 });

interface Listed {
  readonly replays: readonly { readonly id: string; readonly title: string; readonly hostName: string; readonly endedAtUtcMs: number | null; readonly published: boolean }[];
}

function build() {
  const services = makeServices();
  const replays = createReplays(services, async (id) => `name of ${id}`);
  const appFor = (principal: SessionPrincipal | null) => {
    const app = new Hono<{ Bindings: Record<string, never> }>();
    registerRoutes(app, createApiRoutes<Record<string, never>>({ resolveReplays: () => replays }), {
      ...createRuntimeDeps(services, parseAppConfig({})),
      authenticate: () => Promise.resolve({ authenticated: principal !== null, principal }),
      recheckPrincipal: (p: SessionPrincipal) => Promise.resolve(p),
      checkRateLimit: () => Promise.resolve({ allowed: true, remaining: 1, resetAtUtcMs: T0 }),
      deriveActorKey: () => Promise.resolve("actor"),
    });
    return app;
  };
  const list = async (principal: SessionPrincipal) => (await (await appFor(principal).request("/api/studio/replays?channelId=main")).json<Listed>()).replays;
  const status = async (principal: SessionPrincipal | null, query: string) => (await appFor(principal).request(`/api/studio/replays${query}`)).status;
  const post = async (principal: SessionPrincipal | null, path: string, body: Record<string, unknown>) =>
    (await appFor(principal).request(`/api/studio/replays/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ channelId: "main", ...body }) })).status;
  return { services, replays, list, status, post };
}

const dj = who("dj-a", "dj");
const otherDj = who("dj-b", "dj");
const admin = who("boss", "admin");

describe("replays of live shows", () => {
  it("names a show with no name of its own after the scheduled show on at that moment", async () => {
    const t = build();
    const start = new Date(T0 - 600_000).toISOString();
    await new SqlScheduleStore(t.services.usage.database).save({ id: "s", title: "Morning Tide", description: "", djIds: [], startDate: start.slice(0, 10), startTime: start.slice(11, 16), durationMinutes: 60, repeat: "none", untilDate: null, skipDates: [], playlistId: null, createdAtUtcMs: T0 }, 0, "main");
    const zone = await t.services.settings?.get("station");
    expect(zone?.timeZone ?? "UTC").toBe("UTC");
    await t.replays.started({ channelId: "main", userId: "dj-a", title: "" });
    vi.setSystemTime(T0 + 7_200_000);
    await t.replays.started({ channelId: "main", userId: "dj-a", title: "" });
    expect((await t.list(dj)).map((r) => r.title).sort()).toEqual(["", "Morning Tide"]);
  });

  it("keeps the tracks played during a show, the one already playing included", async () => {
    const t = build();
    const history = new SqlPlayHistoryStore(t.services.usage.database);
    const track = (startedAtUtcMs: number, trackId: string) => ({ startedAtUtcMs, trackId, title: trackId, artist: "A", durationMs: 100_000, isJingle: false, djName: null });
    await history.record("main", [track(T0 - 500_000, "long-over"), track(T0 - 50_000, "playing"), track(T0 + 50_000, "during"), track(T0 + 900_000, "after")], 0);
    await t.replays.started({ channelId: "main", userId: "dj-a", title: "Night" });
    vi.setSystemTime(T0 + 200_000);
    await t.replays.seen("main", "dj-a");
    await t.replays.ended("main");
    const rows = await t.services.usage.database.query<{ tracks_json: string } & Record<string, unknown>>("SELECT tracks_json FROM replays", []);
    expect((JSON.parse(rows.rows[0]!.tracks_json) as { trackId: string; atMs: number }[]).map((x) => [x.trackId, x.atMs])).toEqual([["playing", -50_000], ["during", 50_000]]);
  });

  it("places each desk move on the running show's clock", async () => {
    const t = build();
    await t.replays.started({ channelId: "main", userId: "dj-a", title: "Night" });
    await t.replays.desk("main", 2, T0 + 9_000, { type: "deck.play", payload: { deckId: "A" } });
    const rows = await t.services.usage.database.query<{ at_ms: number } & Record<string, unknown>>("SELECT at_ms FROM replay_desk", []);
    expect(rows.rows).toEqual([{ at_ms: 9_000 }]);
  });

  it("ends a show whose DJ went away when they were last there", async () => {
    const t = build();
    await t.replays.started({ channelId: "main", userId: "dj-a", title: "Night" });
    vi.setSystemTime(T0 + 20_000);
    await t.replays.seen("main", "dj-a");
    vi.setSystemTime(T0 + 3_000_000);
    expect(await t.list(dj)).toMatchObject([{ title: "Night", hostName: "name of dj-a", endedAtUtcMs: T0 + 20_000, published: false }]);
  });

  it("lets a DJ publish and delete their own, an admin anyone's, and nobody a running show", async () => {
    const t = build();
    await t.replays.started({ channelId: "main", userId: "dj-a", title: "Night" });
    const id = (await t.list(dj))[0]!.id;
    expect(await t.post(dj, "update", { id, published: true })).toBe(409);
    expect(await t.post(dj, "delete", { id })).toBe(409);
    await t.replays.ended("main");
    expect(await t.list(otherDj)).toEqual([]);
    expect(await t.post(otherDj, "update", { id, published: true })).toBe(404);
    expect(await t.post(otherDj, "delete", { id })).toBe(404);
    expect(await t.post(dj, "update", { id, title: "x".repeat(121) })).toBe(400);
    expect(await t.post(dj, "update", { id, title: "Friday", published: true })).toBe(200);
    expect(await t.list(admin)).toMatchObject([{ title: "Friday", published: true }]);
    expect(await t.post(admin, "delete", { id })).toBe(200);
    expect(await t.list(dj)).toEqual([]);
  });

  it("is closed to listeners, to the signed out and to DJs of another channel", async () => {
    const t = build();
    const listener = who("l", "listener");
    const elsewhere = makePrincipal({ userId: "dj-c", role: "dj", channels: { kind: "channels", channelIds: ["other"] }, issuedAtUtcMs: T0, expiresAtUtcMs: T0 + 3_600_000 });
    for (const [principal, status] of [[null, 401], [listener, 403], [elsewhere, 403]] as const) {
      expect((await t.status(principal, "?channelId=main"))).toBe(status);
      expect(await t.post(principal, "update", { id: "x" })).toBe(status);
      expect(await t.post(principal, "delete", { id: "x" })).toBe(status);
    }
  });

  it("keeps nothing when the admin turns recording off", async () => {
    const t = build();
    await t.services.settings.save("replays", { ...(await t.services.settings.get("replays")), recordShows: false });
    await t.replays.started({ channelId: "main", userId: "dj-a", title: "Night" });
    expect(await t.list(admin)).toEqual([]);
  });
});
