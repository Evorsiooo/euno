import { describe, expect, it } from "vitest";
import { LocalVoiceTransport } from "../../platform/adapters/local/LocalVoiceTransport";
import { type SqlVoiceSessionStore, VoiceTransportError } from "../../platform/adapters/voice";
import type { VoiceTransport } from "../../platform/contracts";
import { VoiceShowService } from "../../worker/voiceShows";
import { NOW, rig } from "./support/voiceRig";

function rigFailingStore(): VoiceShowService {
  const { router } = rig();
  const store = { load: () => Promise.reject(new Error("db down")) } as unknown as SqlVoiceSessionStore;
  return new VoiceShowService({ router, store, log: () => undefined });
}

describe("VoiceShowService: races and clean-up", () => {
  it("closes the room a lost save opened, and keeps the rooms the stored show already has", async () => {
    const closed: string[] = [];
    const a = new LocalVoiceTransport({ providerId: "a", nowFn: () => NOW });
    const spy: VoiceTransport = { providerId: "a", capabilities: a.capabilities, openRoom: (r) => a.openRoom(r), createJoin: (r) => a.createJoin(r), closeRoom: async (ref) => void closed.push(ref) };
    const { service, db } = rig({ transports: [spy], settings: { saveAttempts: 2 } });
    await service.joinAsDj("c", "dj", "host");
    // Another instance wins every save: the attempt's own new show room (none here) must not be confused with the stored one.
    const real = db.execute.bind(db);
    db.execute = (sql, params) => (sql.startsWith("UPDATE voice_sessions") ? real("UPDATE voice_sessions SET version = version + 100", []).then(() => real(sql, params)) : real(sql, params));
    await expect(service.joinAsDj("c", "dj", "host")).rejects.toMatchObject({ name: "VoiceUnavailableError" });
    expect(closed).toEqual([]);
  });

  it("closes a room opened for a show that another instance started first", async () => {
    const closed: string[] = [];
    const a = new LocalVoiceTransport({ providerId: "a", nowFn: () => NOW });
    const spy: VoiceTransport = { providerId: "a", capabilities: a.capabilities, openRoom: (r) => a.openRoom(r), createJoin: (r) => a.createJoin(r), closeRoom: async (ref) => void closed.push(ref) };
    const { service, db, store } = rig({ transports: [spy], settings: { saveAttempts: 1 } });
    const real = db.execute.bind(db);
    let raced = false;
    db.execute = async (sql, params) => {
      if (!raced && sql.startsWith("INSERT INTO voice_sessions")) {
        raced = true;
        await real("INSERT INTO voice_sessions VALUES ('c', ?, 1, ?)", [JSON.stringify({ channelId: "c", sessionId: "other", activeProviderId: "a", usedProviderIds: ["a"], rooms: { a: "a:c:other" } }), NOW]);
      }
      return real(sql, params);
    };
    await expect(service.joinAsDj("c", "dj", "host")).rejects.toMatchObject({ name: "VoiceUnavailableError" });
    expect(closed).toEqual(["a:c:show-1"]);
    expect((await store.load("c"))?.state.sessionId).toBe("other");
  });

  it("does not delete or close a newer show when a stale cleanup loses the race", async () => {
    const closed: string[] = [];
    const a = new LocalVoiceTransport({ providerId: "a", nowFn: () => NOW });
    const spy: VoiceTransport = { providerId: "a", capabilities: a.capabilities, openRoom: (r) => a.openRoom(r), createJoin: (r) => a.createJoin(r), closeRoom: async (ref) => void closed.push(ref) };
    const { service, store, clock, db } = rig({ transports: [spy], settings: { sessionIdleSeconds: 60 } });
    await service.joinAsDj("c", "dj", "host");
    clock.now += 61_000;
    const real = db.execute.bind(db);
    db.execute = async (sql, params) => {
      if (sql.startsWith("DELETE FROM voice_sessions")) await real("UPDATE voice_sessions SET version = version + 1", []);
      return real(sql, params);
    };
    expect(await service.joinAsListener("c", "l")).toEqual({ status: "off" });
    expect(closed).toEqual([]);
    expect((await store.load("c"))?.version).toBe(2);
  });

  it("logs the room reference when closing a room fails, and still forgets the show", async () => {
    const bad: VoiceTransport = { providerId: "a", capabilities: { audioOnly: true, maxParticipants: null, usageMetric: "voice.minutes" }, openRoom: async () => ({ roomRef: "room-9" }), createJoin: async () => ({ providerId: "a", clientKind: "x", endpoint: null, token: "t", expiresAtUtcMs: 0, roomRef: "room-9" }), closeRoom: () => Promise.reject(new VoiceTransportError("unavailable", "HTTP 500")) };
    const { service, store, logs } = rig({ transports: [bad] });
    await service.joinAsDj("c", "dj", "host");
    await service.end("c");
    expect(logs).toEqual(["closing room room-9 on a failed: HTTP 500"]);
    expect(await store.load("c")).toBeNull();
  });

  it("logs the name and message of an unexpected failure", async () => {
    const { logs } = rig();
    await expect(rigFailingStore().end("c")).rejects.toBeDefined();
    const { router } = rig();
    const svc = new VoiceShowService({ router, store: { load: () => Promise.reject(new TypeError("db down")) } as unknown as SqlVoiceSessionStore, log: (d) => logs.push(d) });
    await expect(svc.end("c")).rejects.toBeDefined();
    expect(logs).toContain("end failed: TypeError: db down");
  });

  it("a listener's save after a switch does not extend the show's life", async () => {
    const { service, store, budget, clock } = rig({ settings: { sessionIdleSeconds: 600 } });
    await service.joinAsDj("c", "dj", "host");
    clock.now += 500_000;
    budget.a = "switch";
    await service.joinAsListener("c", "l");
    expect((await store.load("c"))?.updatedAtUtcMs).toBe(NOW);
    clock.now += 101_000;
    expect(await service.joinAsListener("c", "l")).toEqual({ status: "off" });
  });
});

