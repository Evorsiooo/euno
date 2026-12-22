import { describe, expect, it, vi } from "vitest";
import { ListenerVoiceClient, listenAnswer, renewalWaitMs, type ListenerVoiceStatus } from "../../app/features/voice-listener/model/client";
import { LISTENER_VOICE_FALLBACK, listenerVoiceFromAnswer } from "../../app/entities/voice/settings";
import { flush, join, joined, setup } from "./listenerVoiceHarness";

describe("listen answer", () => {
  it("reads off, paused and joined, and treats anything else as failed", () => {
    expect(listenAnswer(200, { ok: true, status: "off" })).toEqual({ kind: "off" });
    expect(listenAnswer(200, { ok: true, status: "paused" })).toEqual({ kind: "paused" });
    expect(listenAnswer(200, { ok: true, status: "joined", join: join("a", "r", 5) })).toMatchObject({ kind: "joined" });
    expect(listenAnswer(503, { ok: true, status: "off" })).toEqual({ kind: "failed" });
    expect(listenAnswer(200, { ok: true, status: "joined", join: { token: 1 } })).toEqual({ kind: "failed" });
    expect(listenAnswer(200, null)).toEqual({ kind: "failed" });
  });
});

describe("public settings read", () => {
  it("keeps the fallback for anything missing or out of range", () => {
    expect(listenerVoiceFromAnswer(null)).toEqual(LISTENER_VOICE_FALLBACK);
    const s = listenerVoiceFromAnswer({ settings: { listenerVoice: { heartbeatIntervalMs: 30_000, retryBaseMs: 5000, retryMaxMs: 10_000_000, recheckMs: "x" } } });
    expect(s.heartbeatIntervalMs).toBe(30_000);
    expect(s.retryMaxMs).toBe(LISTENER_VOICE_FALLBACK.retryMaxMs);
    expect(s.recheckMs).toBe(LISTENER_VOICE_FALLBACK.recheckMs);
  });
});

describe("listener voice client", () => {
  it("connects, counts time with a heartbeat, and renews before the join runs out without reconnecting", async () => {
    const j = join("a", "room1", 600_000);
    const s = setup([joined(j), joined({ ...j, expiresAtUtcMs: 1_200_000 })]);
    s.client.start();
    await flush();
    expect(s.statuses).toEqual(["connecting", "live"]);
    await s.advance(60_000);
    expect(s.log.filter((l) => l === "post /api/voice/heartbeat")).toHaveLength(1);
    await s.advance(480_000); // renew at 540s
    expect(s.log.filter((l) => l === "post /api/voice/listen")).toHaveLength(2);
    expect(s.drivers.a?.connects).toBe(1);
    await s.client.stop();
  });

  it("connects the new room before leaving the old one on a provider switch", async () => {
    const s = setup([joined(join("a", "r1", 100_000)), joined(join("b", "r2", 900_000))]);
    s.client.start();
    await flush();
    await s.advance(40_000);
    expect(s.log.filter((l) => /^(dis)?connect/.test(l))).toEqual(["connect a", "connect b", "disconnect a"]);
    await s.client.stop();
    expect(s.log.at(-1)).toBe("disconnect b");
  });

  it("fades the old room out and the new one in on a switch", async () => {
    const s = setup([joined(join("a", "r1", 100_000)), joined(join("b", "r2", 900_000))], { fadeMs: 100 });
    s.client.start();
    await flush();
    await s.advance(40_000);
    await s.advance(100);
    expect(s.log.filter((l) => /^(volume|disconnect)/.test(l))).toEqual(["volume a 1", "volume b 0", "volume b 0.5", "volume a 0.5", "volume b 1", "volume a 0", "volume b 1", "disconnect a"]);
    await s.client.stop();
  });

  it("keeps the old room when the new provider cannot connect, and retries", async () => {
    const s = setup([joined(join("a", "r1", 100_000)), joined(join("b", "r2", 900_000)), joined(join("a", "r1", 900_000))]);
    s.client.start();
    await flush();
    s.drivers.b = { connects: 0, fail: true, onClosed: () => undefined };
    await s.advance(40_000);
    expect(s.client.currentStatus).toBe("live");
    expect(s.log).not.toContain("disconnect a");
    await s.client.stop();
  });

  it("shows paused and off, leaves, and asks again later", async () => {
    const s = setup([joined(join("a", "r1", 900_000)), { status: 200, body: { ok: true, status: "paused" } }, { status: 200, body: { ok: true, status: "off" } }]);
    s.client.start();
    await flush();
    // The tab comes back a while later, not right after the ask.
    await s.advance(30_000);
    s.client.refresh();
    await flush();
    expect(s.client.currentStatus).toBe("paused");
    expect(s.log).toContain("disconnect a");
    await s.advance(30_000);
    expect(s.client.currentStatus).toBe("off");
    await s.client.stop();
  });

  it("backs off after failures (doubling from the base) and recovers", async () => {
    const s = setup(["fail", "fail", joined(join("a", "r1", 9_000_000))]);
    s.client.start();
    await flush();
    expect(s.fetchMock).toHaveBeenCalledTimes(1);
    await s.advance(999);
    expect(s.fetchMock).toHaveBeenCalledTimes(1);
    await s.advance(1);
    expect(s.fetchMock).toHaveBeenCalledTimes(2);
    await s.advance(2000);
    expect(s.fetchMock).toHaveBeenCalledTimes(3);
    expect(s.client.currentStatus).toBe("live");
    await s.client.stop();
  });

  it("renews a short join before it runs out, and does not loop on a wrong clock", () => {
    expect(renewalWaitMs(3_600_000, 60_000, 30_000)).toBe(3_540_000);
    expect(renewalWaitMs(40_000, 60_000, 30_000)).toBe(20_000);
    // A device clock nearly a whole join ahead makes it look about to run out.
    expect(renewalWaitMs(6_000, 60_000, 30_000)).toBe(15_000);
    expect(renewalWaitMs(-5_000, 60_000, 30_000)).toBe(30_000);
    expect(renewalWaitMs(1e12, 60_000, 30_000)).toBe(2_147_483_647);
  });

  it("leaves a RealtimeKit room before joining the next", async () => {
    const kit = "cloudflare-realtimekit";
    const s = setup([joined(join(kit, "r1", 100_000)), joined(join(kit, "r2", 900_000))]);
    s.client.start();
    await flush();
    await s.advance(40_000);
    expect(s.log.filter((line) => line.startsWith("connect") || line.startsWith("disconnect"))).toEqual([`connect ${kit}`, `disconnect ${kit}`, `connect ${kit}`]);
    await s.client.stop();
  });

  it("ends up live when stopped and started again before the old room is left", async () => {
    const s = setup([joined(join("a", "r1", 9_000_000)), joined(join("a", "r1", 9_000_000))]);
    s.client.start();
    await flush();
    const stopped = s.client.stop();
    s.client.start();
    await stopped;
    await flush();
    expect(s.client.currentStatus).toBe("live");
    await s.client.stop();
  });

  it("asks again when the server does not take the heartbeat", async () => {
    const s = setup([joined(join("a", "r1", 9_000_000)), "fail"], { beatStatus: 500 });
    s.client.start();
    await flush();
    await s.advance(60_000);
    expect(s.fetchMock.mock.calls.filter(([p]) => p === "/api/voice/listen")).toHaveLength(2);
    await s.client.stop();
  });

  it("does not ask again for a tab switch just after an ask", async () => {
    const s = setup([joined(join("a", "r1", 9_000_000)), joined(join("a", "r1", 9_000_000))]);
    s.client.start();
    await flush();
    s.client.refresh();
    expect(s.fetchMock).toHaveBeenCalledTimes(1);
    await s.advance(30_000);
    s.client.refresh();
    expect(s.fetchMock.mock.calls.filter(([p]) => p === "/api/voice/listen")).toHaveLength(2);
    await s.client.stop();
  });

  it("asks again after the connection closes by itself", async () => {
    const s = setup([joined(join("a", "r1", 9_000_000)), joined(join("a", "r1", 9_000_000))]);
    s.client.start();
    await flush();
    s.drivers.a?.onClosed();
    expect(s.client.currentStatus).toBe("reconnecting");
    await s.advance(1000);
    expect(s.client.currentStatus).toBe("live");
    expect(s.drivers.a?.connects).toBe(2);
    await s.client.stop();
  });

  it("asks again when the heartbeat says the show is over, and stops counting", async () => {
    const s = setup([joined(join("a", "r1", 9_000_000)), { status: 200, body: { ok: true, status: "off" } }], { beat: { ok: true, status: "off" } });
    s.client.start();
    await flush();
    await s.advance(60_000);
    expect(s.client.currentStatus).toBe("off");
    const beats = () => s.log.filter((l) => l === "post /api/voice/heartbeat").length;
    const before = beats();
    await s.advance(180_000);
    expect(beats()).toBe(before);
    await s.client.stop();
  });

  it("stop leaves, silences every timer, and drops a late answer", async () => {
    const s = setup([joined(join("a", "r1", 9_000_000))]);
    s.client.start();
    await s.client.stop();
    await flush();
    expect(s.client.currentStatus).toBe("off");
    await s.advance(600_000);
    expect(s.fetchMock).toHaveBeenCalledTimes(1);
    expect(s.drivers.a?.connects ?? 0).toBe(0);
    s.client.start();
    s.client.start();
    expect(s.fetchMock).toHaveBeenCalledTimes(2);
    await s.client.stop();
  });

  it("shows reconnecting when the first join fails (no driver or no network)", async () => {
    const s = setup(["fail"]);
    s.client.start();
    await flush();
    expect(s.client.currentStatus).toBe("reconnecting");
    await s.client.stop();
  });

  it("shortens a wait by the jitter setting", async () => {
    const s = setup(["fail", joined(join("a", "r1", 9_000_000))], { jitter: 0.5, random: 0 });
    s.client.start();
    await flush();
    await s.advance(1000);
    expect(s.fetchMock).toHaveBeenCalledTimes(2);
    await s.client.stop();
  });

  it("does not open a second connection when the tab comes back while one is connecting", async () => {
    const s = setup([joined(join("a", "r1", 9_000_000)), joined(join("a", "r1", 9_000_000))], { connectDelay: true });
    s.client.start();
    await new Promise((r) => setTimeout(r, 5));
    s.client.refresh();
    await new Promise((r) => setTimeout(r, 50));
    expect(s.drivers.a?.connects).toBe(1);
    expect(s.fetchMock.mock.calls.filter(([p]) => p === "/api/voice/listen")).toHaveLength(1);
    await s.client.stop();
  });

  it("does not report live or start counting when stopped while the old room is being left", async () => {
    const s = setup([joined(join("a", "r1", 100_000)), joined(join("b", "r2", 900_000))]);
    s.client.start();
    await flush();
    const closeA = s.drivers.a;
    expect(closeA).toBeDefined();
    await s.advance(40_000);
    await s.client.stop();
    await flush();
    expect(s.client.currentStatus).toBe("off");
    const beats = s.log.filter((l) => l === "post /api/voice/heartbeat").length;
    await s.advance(300_000);
    expect(s.log.filter((l) => l === "post /api/voice/heartbeat").length).toBe(beats);
  });

  it("backs off when a connection keeps dropping, and keeps one heartbeat chain", async () => {
    const s = setup(Array.from({ length: 5 }, () => joined(join("a", "r1", 9_000_000))));
    s.client.start();
    await flush();
    s.drivers.a?.onClosed();
    await s.advance(1000);
    s.drivers.a?.onClosed();
    await s.advance(1999);
    expect(s.drivers.a?.connects).toBe(2);
    await s.advance(1);
    expect(s.drivers.a?.connects).toBe(3);
    await s.advance(120_000);
    expect(s.log.filter((l) => l === "post /api/voice/heartbeat")).toHaveLength(2);
    await s.client.stop();
  });
});

describe("ListenerVoiceClient on a browser without AbortSignal.timeout and AbortSignal.any", () => {
  it("still gives up on a request that never answers", async () => {
    vi.useFakeTimers();
    const signal = AbortSignal as unknown as { timeout?: unknown; any?: unknown };
    const saved = { timeout: signal.timeout, any: signal.any };
    signal.timeout = undefined;
    signal.any = undefined;
    try {
      const statuses: ListenerVoiceStatus[] = [];
      let aborted = false;
      const client = new ListenerVoiceClient({
        channelId: "main",
        settings: () => ({ ...LISTENER_VOICE_FALLBACK, retryBaseMs: 1000, retryMaxMs: 8000, retryJitterRatio: 0 }),
        requestTimeoutSeconds: () => 5,
        loadDriver: async () => null,
        onStatus: (s) => statuses.push(s),
        fetch: ((_path: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              aborted = true;
              reject(new Error("aborted"));
            });
          })) as unknown as typeof fetch,
      });
      client.start();
      await vi.advanceTimersByTimeAsync(6_000);
      expect(aborted).toBe(true);
      await client.stop();
    } finally {
      signal.timeout = saved.timeout;
      signal.any = saved.any;
      vi.useRealTimers();
    }
  });
});

describe("listener voice volume and blocked audio", () => {
  it("gives each driver the volume, before it connects and when it changes, and passes a tap on", async () => {
    const t = setup([joined(join("livekit", "r1", 3_600_000))]);
    t.client.setVolume(0.4);
    t.client.start();
    await vi.waitFor(() => expect(t.client.currentStatus).toBe("live"));
    expect(t.log.indexOf("volume livekit 0.4")).toBeLessThan(t.log.indexOf("connect livekit"));
    t.client.setVolume(0.9);
    expect(t.log).toContain("volume livekit 0.9");
    expect(t.client.isAudioBlocked()).toBe(true);
    await t.client.resumeAudio();
    expect(t.log).toContain("resume livekit");
  });
});

describe("a move or a pause reaches a connected listener at the next heartbeat", () => {
  it.each([
    ["moved", { ok: true, status: "counted", providerId: "b" }],
    ["paused", { ok: true, status: "paused" }],
  ])("asks again when the show has %s", async (_name, beat) => {
    const s = setup([joined(join("a", "r1", 9_000_000)), joined(join("a", "r1", 9_000_000))], { beat });
    s.client.start();
    await flush();
    await s.advance(60_000);
    await flush();
    expect(s.log.filter((l) => l === "post /api/voice/listen")).toHaveLength(2);
    await s.client.stop();
  });
});
