import { describe, expect, it } from "vitest";
import { LocalVoiceTransport } from "../../platform/adapters/local/LocalVoiceTransport";
import { SqlVoiceSessionStore, VoiceRouter, VoiceTransportError, type VoiceSessionState } from "../../platform/adapters/voice";
import {
  type JoinDescriptor,
  type VoiceTransport,
  type VoiceUsageEvent,
} from "../../platform/contracts";
import { VoiceShowService } from "../../worker/voiceShows";
import { openTestDatabase } from "./support/services";
import { NOW, rig } from "./support/voiceRig";

describe("SqlVoiceSessionStore", () => {
  const state: VoiceSessionState = { channelId: "c", sessionId: "s", activeProviderId: "a", usedProviderIds: ["a"], rooms: { a: "a:c:s" } };

  it("saves and reads back a show, and only the writer who read the latest version may change it", async () => {
    const store = new SqlVoiceSessionStore(openTestDatabase());
    expect(await store.load("c")).toBeNull();
    expect(await store.save(state, null, NOW)).toBe(true);
    expect(await store.save(state, null, NOW)).toBe(false);
    expect(await store.load("c")).toEqual({ state, version: 1, updatedAtUtcMs: NOW });
    const next = { ...state, activeProviderId: "b" };
    expect(await store.save(next, 1, NOW + 5)).toBe(true);
    expect(await store.save({ ...state, activeProviderId: "x" }, 1, NOW + 6)).toBe(false);
    expect(await store.load("c")).toEqual({ state: next, version: 2, updatedAtUtcMs: NOW + 5 });
  });

  it("does not bring back a show that was ended while a writer held an old version", async () => {
    const store = new SqlVoiceSessionStore(openTestDatabase());
    await store.save(state, null, NOW);
    expect(await store.remove("c", 1)).toBe(true);
    expect(await store.remove("c", 1)).toBe(false);
    expect(await store.save(state, 1, NOW)).toBe(false);
    expect(await store.load("c")).toBeNull();
  });

  it("removes only the version the caller read, so a late cleanup cannot delete a newer show", async () => {
    const store = new SqlVoiceSessionStore(openTestDatabase());
    await store.save(state, null, NOW);
    await store.save(state, 1, NOW);
    expect(await store.remove("c", 1)).toBe(false);
    expect((await store.load("c"))?.version).toBe(2);
    expect(await store.remove("c", 2)).toBe(true);
  });

  it("drops a damaged row so the next show can start", async () => {
    const db = openTestDatabase();
    const store = new SqlVoiceSessionStore(db);
    for (const bad of ["not json", "[]", '{"channelId":"c"}', '{"channelId":"c","sessionId":1,"activeProviderId":null,"usedProviderIds":[],"rooms":{}}', '{"channelId":"c","sessionId":"s","activeProviderId":5,"usedProviderIds":[],"rooms":{}}']) {
      await db.execute("INSERT OR REPLACE INTO voice_sessions (channel_id, state_json, version, updated_at_utc_ms) VALUES ('c', ?, 3, ?)", [bad, NOW]);
      expect(await store.load("c")).toBeNull();
      expect((await db.query("SELECT 1 FROM voice_sessions")).rows).toHaveLength(0);
    }
    expect(await store.save(state, null, NOW)).toBe(true);
  });

  it("keeps only well-formed provider ids and rooms from stored JSON", async () => {
    const db = openTestDatabase();
    await db.execute("INSERT INTO voice_sessions VALUES ('c', ?, 1, ?)", [JSON.stringify({ ...state, usedProviderIds: ["a", 7], rooms: { a: "r", b: 9 } }), NOW]);
    expect((await new SqlVoiceSessionStore(db).load("c"))?.state).toMatchObject({ usedProviderIds: ["a"], rooms: { a: "r" } });
  });
});

describe("VoiceShowService: DJ", () => {
  it("starts a show on the best provider, stores it, and counts the join's whole life in minutes", async () => {
    const { service, store, events } = rig();
    const out = await service.joinAsDj("c", "dj", "host");
    expect(out).toMatchObject({ plan: "start", backup: null, join: { providerId: "a", expiresAtUtcMs: NOW + 600_000 } });
    expect((await store.load("c"))?.state).toMatchObject({ sessionId: "show-1", activeProviderId: "a", usedProviderIds: ["a"], rooms: { a: "a:c:show-1" } });
    expect(events).toEqual([{ providerId: "a", metric: "voice.minutes", amount: 10, atUtcMs: NOW }]);
  });

  it("joins the same show again with the same room, and uses the admin's join life", async () => {
    const { service, store, events } = rig({ settings: { joinTtlSeconds: 90 } });
    await service.joinAsDj("c", "dj", "host");
    const again = await service.joinAsDj("c", "dj", "cohost");
    expect(again.join.expiresAtUtcMs).toBe(NOW + 90_000);
    expect((await store.load("c"))?.version).toBe(2);
    expect(Object.keys((await store.load("c"))?.state.rooms ?? {})).toEqual(["a"]);
    expect(events.map((e) => e.amount)).toEqual([2, 2]);
  });

  it("pre-warms the next provider when the active one is near its limit, and switches when it is full", async () => {
    const { service, store, budget, events } = rig();
    await service.joinAsDj("c", "dj", "host");
    budget.a = "prepare";
    const warm = await service.joinAsDj("c", "dj", "host");
    expect(warm).toMatchObject({ plan: "prepare", join: { providerId: "a" }, backup: { providerId: "b" } });
    expect((await store.load("c"))?.state).toMatchObject({ activeProviderId: "a", rooms: { a: "a:c:show-1", b: "b:c:show-1" } });
    expect(events.filter((e) => e.providerId === "b")).toHaveLength(1);
    budget.a = "switch";
    const moved = await service.joinAsDj("c", "dj", "host");
    expect(moved.join.providerId).toBe("b");
    expect((await store.load("c"))?.state).toMatchObject({ activeProviderId: "b", usedProviderIds: ["a", "b"] });
  });

  it("keeps the DJ's join when pre-warming fails, and logs the reason", async () => {
    const failing: VoiceTransport = {
      providerId: "b",
      capabilities: { audioOnly: true, maxParticipants: null, usageMetric: "voice.minutes" },
      openRoom: () => Promise.reject(new VoiceTransportError("unavailable", "HTTP 503")),
      createJoin: () => Promise.reject(new Error("never")),
      closeRoom: () => Promise.resolve(),
    };
    const { service, budget, logs } = rig({ transports: [new LocalVoiceTransport({ providerId: "a", nowFn: () => NOW }), failing] });
    await service.joinAsDj("c", "dj", "host");
    budget.a = "prepare";
    expect(await service.joinAsDj("c", "dj", "host")).toMatchObject({ plan: "prepare", backup: null, join: { providerId: "a" } });
    expect(logs.join("\n")).toContain("pre-warm on b failed: HTTP 503");
  });

  it("starts a new show after the idle time and closes the old show's rooms", async () => {
    const closed: string[] = [];
    const a = new LocalVoiceTransport({ providerId: "a", nowFn: () => NOW });
    const spy: VoiceTransport = { ...a, providerId: "a", capabilities: a.capabilities, openRoom: (r) => a.openRoom(r), createJoin: (r) => a.createJoin(r), closeRoom: async (ref) => void closed.push(ref) };
    const { service, store, clock } = rig({ settings: { sessionIdleSeconds: 60 }, transports: [spy] });
    await service.joinAsDj("c", "dj", "host");
    clock.now += 60_000;
    await service.joinAsDj("c", "dj", "host");
    expect(closed).toEqual([]);
    clock.now += 60_001;
    await service.joinAsDj("c", "dj", "host");
    expect(closed).toEqual(["a:c:show-1"]);
    expect((await store.load("c"))?.state.sessionId).toBe("show-2");
  });

  it("throws the generic error, never provider detail, when every provider fails", async () => {
    const down: VoiceTransport = {
      providerId: "a",
      capabilities: { audioOnly: true, maxParticipants: null, usageMetric: "voice.minutes" },
      openRoom: () => Promise.reject(new VoiceTransportError("unavailable", "HTTP 503 secret-detail")),
      createJoin: () => Promise.reject(new Error("never")),
      closeRoom: () => Promise.resolve(),
    };
    const { service, logs } = rig({ transports: [down] });
    await expect(service.joinAsDj("c", "dj", "host")).rejects.toMatchObject({ name: "VoiceUnavailableError", message: "Voice is unavailable right now." });
    expect(logs.join("\n")).toContain("secret-detail");
  });

  it("fails as busy, not by opening two shows, when another instance keeps changing the show", async () => {
    const { service, db, logs } = rig();
    await service.joinAsDj("c", "dj", "host");
    // Another instance saves between every read and write: simulate by bumping the version on each query.
    const realExecute = db.execute.bind(db);
    db.execute = (sql, params) => {
      if (sql.startsWith("UPDATE voice_sessions")) return realExecute("UPDATE voice_sessions SET version = version + 100", []).then(() => realExecute(sql, params));
      return realExecute(sql, params);
    };
    await expect(service.joinAsDj("c", "dj", "host")).rejects.toMatchObject({ name: "VoiceUnavailableError" });
    expect(logs.at(-1)).toBe("dj join failed: busy");
  });

  it("closes the rooms and forgets the show on end, and ending nothing is fine", async () => {
    const { service, store, logs } = rig();
    await service.end("c");
    await service.joinAsDj("c", "dj", "host");
    await service.end("c");
    expect(await store.load("c")).toBeNull();
    expect(logs).toEqual([]);
    await expect(rigFailingStore().end("c")).rejects.toMatchObject({ name: "VoiceUnavailableError" });
  });
});

describe("VoiceShowService: the studio lease", () => {
  it("refuses a DJ without one, and ends the voice when it ends", async () => {
    const { router, store } = rig();
    let lease: { holderId: string; expiresAtUtcMs: number; epoch: number } | null = null;
    const coordinator = { getLease: () => Promise.resolve(lease) };
    const service = new VoiceShowService({ router, store, coordinator, log: () => undefined, nowFn: () => NOW });
    await expect(service.joinAsDj("c", "dj", "host")).rejects.toMatchObject({ name: "VoiceUnavailableError" });
    lease = { holderId: "dj", expiresAtUtcMs: NOW + 30_000, epoch: 1 };
    await service.joinAsDj("c", "dj", "host");
    expect((await service.joinAsListener("c", "l")).status).toBe("joined");
    lease = null;
    expect(await service.joinAsListener("c", "l")).toEqual({ status: "off" });
    expect(await store.load("c")).toBeNull();
  });
});

describe("VoiceShowService: a takeover", () => {
  it("closes the old show, starts a new one for the new DJ and refuses the replaced DJ", async () => {
    const { router, store } = rig();
    let lease = { holderId: "dj-a", expiresAtUtcMs: NOW + 30_000, epoch: 1 };
    const service = new VoiceShowService({ router, store, coordinator: { getLease: () => Promise.resolve(lease) }, log: () => undefined, nowFn: () => NOW });
    await service.joinAsDj("c", "dj-a", "host");
    const first = (await store.load("c"))?.state.sessionId;
    lease = { holderId: "dj-b", expiresAtUtcMs: NOW + 30_000, epoch: 2 };
    expect(await service.joinAsListener("c", "l")).toEqual({ status: "off" });
    await expect(service.joinAsDj("c", "dj-a", "cohost")).rejects.toMatchObject({ name: "VoiceUnavailableError" });
    await service.joinAsDj("c", "dj-b", "host");
    expect((await store.load("c"))?.state).toMatchObject({ leaseEpoch: 2 });
    expect((await store.load("c"))?.state.sessionId).not.toBe(first);
  });
});

function rigFailingStore(): VoiceShowService {
  const { router } = rig();
  const store = { load: () => Promise.reject(new Error("db down")) } as unknown as SqlVoiceSessionStore;
  return new VoiceShowService({ router, store, log: () => undefined });
}

describe("VoiceShowService: listeners", () => {
  it("says off when no show is live, and joins once one is, without writing to the database", async () => {
    const { service, store, events } = rig();
    expect(await service.joinAsListener("c", "l1")).toEqual({ status: "off" });
    await service.joinAsDj("c", "dj", "host");
    const before = (await store.load("c"))?.version;
    const out = await service.joinAsListener("c", "l1");
    expect(out).toMatchObject({ status: "joined", join: { providerId: "a", expiresAtUtcMs: NOW + 600_000 } });
    expect((await store.load("c"))?.version).toBe(before);
    expect(events.map((e) => e.amount)).toEqual([10, 1]);
  });

  it("counts a listener's join as the admin's start minutes, then only the minutes the listener reports being connected", async () => {
    const { service, events } = rig({ settings: { listenerJoinMinutes: 2, listenerHeartbeatMinutes: 3 } });
    expect(await service.listenerHeartbeat("c")).toEqual({ status: "off" });
    await service.joinAsDj("c", "dj", "host");
    await service.joinAsListener("c", "l1");
    expect(await service.listenerHeartbeat("c")).toEqual({ status: "counted", providerId: "a" });
    expect(events.map((e) => [e.providerId, e.amount])).toEqual([["a", 10], ["a", 2], ["a", 3]]);
  });

  it("counts nothing for a listener start of 0 minutes, and counts heartbeats on the provider the show moved to", async () => {
    const { service, events, budget } = rig({ settings: { listenerJoinMinutes: 0 } });
    await service.joinAsDj("c", "dj", "host");
    budget.a = "switch";
    await service.joinAsDj("c", "dj", "host");
    await service.joinAsListener("c", "l1");
    expect(await service.listenerHeartbeat("c")).toEqual({ status: "counted", providerId: "b" });
    expect(events.map((e) => [e.providerId, e.amount])).toEqual([["a", 10], ["b", 10], ["b", 1]]);
  });

  it("tells a connected listener when no allowance is left", async () => {
    const { service, budget } = rig();
    await service.joinAsDj("c", "dj", "host");
    budget.a = "exhausted";
    budget.b = "exhausted";
    expect(await service.listenerHeartbeat("c")).toEqual({ status: "paused" });
  });

  it("leaves a move at the switch point to the DJ, so listeners never get there first", async () => {
    const { service, store, budget } = rig();
    await service.joinAsDj("c", "dj", "host");
    budget.a = "switch";
    expect(await service.joinAsListener("c", "l1")).toMatchObject({ status: "joined", join: { providerId: "a" } });
    expect((await store.load("c"))?.state.activeProviderId).toBe("a");
  });

  it("follows a switch once the provider is used up, saving the new one once", async () => {
    const { service, store, budget } = rig();
    await service.joinAsDj("c", "dj", "host");
    budget.a = "exhausted";
    expect(await service.joinAsListener("c", "l1")).toMatchObject({ status: "joined", join: { providerId: "b" } });
    expect((await store.load("c"))?.state.activeProviderId).toBe("b");
    expect(await service.joinAsListener("c", "l2")).toMatchObject({ join: { providerId: "b" } });
    expect((await store.load("c"))?.version).toBe(2);
  });

  it("answers paused, not an error, when the free voice is used up, and the DJ still joins", async () => {
    const { service, budget } = rig();
    await service.joinAsDj("c", "dj", "host");
    budget.a = "exhausted";
    budget.b = "exhausted";
    expect(await service.joinAsListener("c", "l1")).toEqual({ status: "paused" });
    expect(await service.joinAsDj("c", "dj", "host")).toMatchObject({ join: { providerId: "a" } });
  });

  it("does not use a show that is over", async () => {
    const { service, clock, store } = rig({ settings: { sessionIdleSeconds: 60 } });
    await service.joinAsDj("c", "dj", "host");
    clock.now += 61_000;
    expect(await service.joinAsListener("c", "l1")).toEqual({ status: "off" });
    expect(await store.load("c")).toBeNull();
  });

  it("works with the seed settings when none are supplied", async () => {
    const { router, store } = rig();
    const service = new VoiceShowService({ router, store, log: () => undefined, nowFn: () => NOW });
    await service.joinAsDj("c", "dj", "host");
    expect((await service.joinAsListener("c", "l")).status).toBe("joined");
  });
});

describe("VoiceRouter: usage of a join and closing a show", () => {
  const descriptor = (providerId: string, roomRef = "r"): JoinDescriptor => ({ providerId, clientKind: "x", endpoint: null, token: "t", expiresAtUtcMs: 0, roomRef });
  const peakTransport = (people: number | Error): VoiceTransport => ({
    providerId: "lk",
    capabilities: { audioOnly: true, maxParticipants: null, usageMetric: "voice.peak_participants" },
    openRoom: async () => ({ roomRef: "r" }),
    createJoin: async () => descriptor("lk"),
    closeRoom: async () => undefined,
    countParticipants: async () => { if (people instanceof Error) throw people; return people; },
  });

  it("counts minutes rounded up for minute providers, and people now plus the joiner for a people cap", async () => {
    const events: VoiceUsageEvent[] = [];
    const local = new LocalVoiceTransport({ providerId: "a", nowFn: () => NOW });
    const router = new VoiceRouter({ transports: [local, peakTransport(4)], budget: { state: async () => "ok" }, usage: { record: (e) => void events.push(e) }, nowFn: () => NOW });
    await router.recordJoinUsage(descriptor("a"), 61);
    await router.recordJoinUsage(descriptor("lk"), 61);
    await router.recordJoinUsage(descriptor("unknown"), 61);
    expect(events.map((e) => [e.providerId, e.metric, e.amount])).toEqual([["a", "voice.minutes", 2], ["lk", "voice.peak_participants", 5]]);
  });

  it("never throws when counting fails, and logs why", async () => {
    const logs: string[] = [];
    const sinkFails = { record: () => { throw new Error("boom"); } };
    const router = new VoiceRouter({ transports: [peakTransport(new VoiceTransportError("unavailable", "HTTP 502"))], budget: { state: async () => "ok" }, usage: sinkFails, log: (d) => logs.push(d) });
    await router.recordJoinUsage(descriptor("lk"), 60);
    expect(logs).toEqual(["usage count failed for lk: HTTP 502"]);
    const sinkRouter = new VoiceRouter({ transports: [new LocalVoiceTransport({ providerId: "a" })], budget: { state: async () => "ok" }, usage: sinkFails, log: (d) => logs.push(d) });
    await sinkRouter.recordJoinUsage(descriptor("a"), 60);
    expect(logs.at(-1)).toBe("usage count failed for a: error");
  });

  it("ends every room of a show and keeps going when one fails", async () => {
    const closed: string[] = [];
    const logs: string[] = [];
    const ok = (id: string): VoiceTransport => ({ ...peakTransport(0), providerId: id, closeRoom: async (ref) => void closed.push(`${id}:${ref}`) });
    const bad: VoiceTransport = { ...peakTransport(0), providerId: "bad", closeRoom: () => Promise.reject(new VoiceTransportError("unavailable", "HTTP 500")) };
    const router = new VoiceRouter({ transports: [ok("x"), bad, ok("y")], budget: { state: async () => "ok" }, log: (d) => logs.push(d) });
    await router.closeRooms({ channelId: "c", sessionId: "s", activeProviderId: "x", usedProviderIds: [], rooms: { x: "1", bad: "2", y: "3", gone: "4" } });
    expect(closed.sort()).toEqual(["x:1", "y:3"]);
    expect(logs).toEqual(["closing room 2 on bad failed: HTTP 500"]);
  });
});
