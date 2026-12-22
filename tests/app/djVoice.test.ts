import { describe, expect, it, vi } from "vitest";
import { createMicControl } from "../../app/features/studio/model/mic";
import type { Publisher } from "../../app/features/studio/model/publish/types";
import type { StudioState } from "../../app/features/studio/model/session";
import { createDjVoice } from "../../app/features/studio/model/voice";
import type { VoiceApi, VoiceState } from "../../app/features/studio/model/voiceApi";
import type { VoiceJoin } from "../../app/entities/voice/join";

type FakeTrack = MediaStreamTrack & { stopped: boolean; end(): void };
function track(): FakeTrack {
  let ended: (() => void) | null = null;
  const made = {
    enabled: true,
    stopped: false,
    stop() {
      made.stopped = true;
    },
    clone() {
      const copy = track();
      copy.enabled = made.enabled;
      return copy;
    },
    addEventListener: (_name: string, listener: () => void) => void (ended = listener),
    end: () => ended?.(),
  };
  return made as unknown as FakeTrack;
}

const TTL = 600_000;
const join = (providerId: string, expiresAtUtcMs: number): VoiceJoin => ({ providerId, clientKind: providerId, endpoint: null, token: "t", expiresAtUtcMs, roomRef: `room-${providerId}` });

function setup() {
  const clock = { now: 0 };
  const timers: { work: () => void; ms: number; off: boolean }[] = [];
  const server = { active: "a", backup: null as string | null, plan: "stay", paused: false, down: false, joins: 0, unreachable: "" };
  const api: VoiceApi = {
    join: async () => {
      if (server.down) return null;
      server.joins += 1;
      return { join: join(server.active, clock.now + TTL), backup: server.backup === null ? null : join(server.backup, clock.now + TTL) };
    },
    state: async (): Promise<VoiceState | null> => ({ activeProviderId: server.active, plan: server.plan, listenersPaused: server.paused }),
  };
  const sending = new Map<string, { track: MediaStreamTrack; drop: () => void }>();
  /** Holds connections open mid-way when a test sets it. */
  const gate = { wait: Promise.resolve() };
  /** Every track a room was ever sent. */
  const open = new Set<MediaStreamTrack>();
  const loadPublisher = async (kind: string): Promise<Publisher> => ({
    connect: async (_join, mic, onClosed) => {
      if (server.unreachable === kind) throw new Error("unreachable");
      await gate.wait;
      open.add(mic);
      sending.set(kind, { track: mic, drop: onClosed });
    },
    disconnect: async () => void sending.delete(kind),
  });
  const voice = createDjVoice({
    api,
    loadPublisher,
    settings: () => ({ renewBeforeExpiryMs: 60_000, retryBaseMs: 1_000, retryMaxMs: 8_000, recheckMs: 5_000 }),
    now: () => clock.now,
    setTimer: (work, ms) => {
      const timer = { work, ms, off: false };
      timers.push(timer);
      return () => void (timer.off = true);
    },
  });
  /** Lets pending promises finish. */
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const tick = async (advanceMs?: number) => {
    const timer = timers.filter((t) => !t.off).at(-1);
    if (timer === undefined) return;
    timer.off = true;
    clock.now += advanceMs ?? timer.ms;
    timer.work();
    await settle();
  };
  return { voice, server, sending, clock, timers, tick, settle, gate, open };
}

describe("DJ voice", () => {
  it("sends a copy of the microphone to the show's room, mutes it, and leaves on stop", async () => {
    const t = setup();
    const mic = track();
    t.voice.start(mic);
    await t.settle();
    expect(t.voice.state().status).toBe("live");
    const sent = t.sending.get("a")!.track as FakeTrack;
    expect(sent).not.toBe(mic);
    t.voice.setMuted(true);
    expect([mic.enabled, sent.enabled]).toEqual([false, false]);
    t.voice.stop();
    expect(t.sending.size).toBe(0);
    expect(sent.stopped).toBe(true);
    expect(mic.stopped).toBe(false);
  });

  it("asks only for the show's state between joins, and joins again before the join runs out", async () => {
    const t = setup();
    t.voice.start(track());
    await t.settle();
    await t.tick();
    expect(t.server.joins).toBe(1);
    await t.tick(TTL);
    expect(t.server.joins).toBe(2);
  });

  it("sends to the next provider before a switch, and to the old one until listeners there have moved", async () => {
    const t = setup();
    t.voice.start(track());
    await t.settle();
    Object.assign(t.server, { plan: "prepare", backup: "b" });
    await t.tick();
    expect([...t.sending.keys()].sort()).toEqual(["a", "b"]);
    await t.tick();
    expect(t.server.joins).toBe(2);
    Object.assign(t.server, { active: "b", backup: null, plan: "stay" });
    await t.tick();
    expect([...t.sending.keys()].sort()).toEqual(["a", "b"]);
    await t.tick(TTL);
    await t.tick();
    expect([...t.sending.keys()]).toEqual(["b"]);
  });

  it("joins again as soon as the switch point is reached, once, so the DJ moves first", async () => {
    const t = setup();
    t.voice.start(track());
    await t.settle();
    t.server.plan = "switch";
    await t.tick();
    expect(t.server.joins).toBe(2);
    // The move could not be made: it is not asked for again on every look.
    await t.tick();
    await t.tick();
    expect(t.server.joins).toBe(2);
  });

  it("asks for the move again when the first request failed", async () => {
    const t = setup();
    t.voice.start(track());
    await t.settle();
    Object.assign(t.server, { plan: "switch", down: true });
    await t.tick();
    expect(t.server.joins).toBe(1);
    t.server.down = false;
    await t.tick();
    expect(t.server.joins).toBe(2);
  });

  it("reconnects with growing waits after a drop, and says voice is paused when the server does", async () => {
    const t = setup();
    t.voice.start(track());
    await t.settle();
    t.server.paused = true;
    await t.tick();
    expect(t.voice.state().listenersPaused).toBe(true);
    t.server.unreachable = "a";
    t.sending.get("a")!.drop();
    expect(t.voice.state().status).toBe("reconnecting");
    expect(t.timers.at(-1)!.ms).toBe(1_000);
    await t.tick();
    expect(t.timers.at(-1)!.ms).toBe(2_000);
    t.server.unreachable = "";
    await t.tick();
    expect(t.voice.state().status).toBe("live");
    // Every try used the join already held.
    expect(t.server.joins).toBe(1);
  });

  it("never runs two connections at once, so ending the show closes every one", async () => {
    const t = setup();
    t.voice.start(track());
    await t.settle();
    let release = () => {};
    t.gate.wait = new Promise<void>((resolve) => (release = resolve));
    Object.assign(t.server, { plan: "prepare", backup: "b" });
    await t.tick();
    // The room in use drops while the next one is still connecting.
    t.sending.get("a")!.drop();
    await t.tick();
    release();
    await t.settle();
    await t.tick();
    t.voice.stop();
    expect([...t.open].every((sent) => (sent as FakeTrack).stopped)).toBe(true);
    expect(t.sending.size).toBe(0);
  });

  it("asks for one join only when the next provider cannot be had or reached", async () => {
    for (const unreachable of ["", "b"]) {
      const t = setup();
      t.voice.start(track());
      await t.settle();
      Object.assign(t.server, { plan: "prepare", backup: unreachable === "" ? null : "b", unreachable });
      for (let i = 0; i < 8; i += 1) await t.tick();
      expect(t.server.joins).toBe(2);
      // The show then moves there: one more join, however many tries it takes to get in.
      if (unreachable === "") continue;
      Object.assign(t.server, { active: "b", backup: null, plan: "stay" });
      for (let i = 0; i < 8; i += 1) await t.tick();
      expect(t.server.joins).toBe(3);
      expect(t.voice.state().status).toBe("reconnecting");
      t.server.unreachable = "";
      await t.tick();
      expect(t.voice.state().status).toBe("live");
      expect(t.server.joins).toBe(3);
    }
  });

  it("says voice is not available when no join was ever had", async () => {
    const t = setup();
    t.server.down = true;
    t.voice.start(track());
    await t.settle();
    expect(t.voice.state().status).toBe("unavailable");
  });
});

describe("microphone and show", () => {
  function control(open: () => Promise<MediaStreamTrack | null>) {
    let state: StudioState = { phase: "off", problem: null };
    let notify = () => {};
    const show = { state: () => state, subscribe: (listener: () => void) => ((notify = listener), () => {}) };
    const voice = { start: vi.fn(), stop: vi.fn(), setMuted: vi.fn() };
    const move = (next: StudioState) => {
      state = next;
      notify();
    };
    const live = () => move({ phase: "live", sinceMs: 1, reconnectUntilMs: null, ending: false, commandFailed: false });
    const silent: (() => void)[] = [];
    const unwatch = vi.fn();
    const watch = (_track: MediaStreamTrack, onSilent: () => void) => (silent.push(onSilent), unwatch);
    return { mic: createMicControl(show, voice, open, watch), voice, move, live, silent, unwatch };
  }

  it("does not go live without a microphone", async () => {
    const t = control(async () => null);
    const start = vi.fn(async () => {});
    await t.mic.goLive(start);
    expect(start).not.toHaveBeenCalled();
    expect(t.mic.state()).toBe("refused");
  });

  it("starts the voice once the show has, asks once, and lets go of the microphone when the show ends", async () => {
    const mic = track();
    const open = vi.fn(async () => mic);
    const t = control(open);
    await t.mic.goLive(async () => t.live());
    expect(open).toHaveBeenCalledTimes(1);
    expect(t.voice.start).toHaveBeenCalledWith(mic);
    t.mic.toggleMute();
    expect(t.mic.state()).toBe("muted");
    t.move({ phase: "off", problem: null });
    expect(mic.stopped).toBe(true);
    expect(t.voice.stop).toHaveBeenCalled();
    expect(t.mic.state()).toBe("none");
  });

  it("mutes on dead air, says so, and stops watching when the show ends", async () => {
    const t = control(async () => track());
    await t.mic.goLive(async () => t.live());
    t.silent[0]!();
    expect(t.mic.state()).toBe("silenced");
    expect(t.voice.setMuted).toHaveBeenLastCalledWith(true);
    t.mic.toggleMute();
    expect(t.mic.state()).toBe("live");
    t.move({ phase: "off", problem: null });
    expect(t.unwatch).toHaveBeenCalled();
  });

  it("lets go of the microphone when the show does not start", async () => {
    const mic = track();
    const t = control(async () => mic);
    await t.mic.goLive(async () => {});
    expect(mic.stopped).toBe(true);
    expect(t.voice.start).not.toHaveBeenCalled();
  });

  it("asks for the microphone again for a show picked up after a reload, and after the device goes away", async () => {
    const mic = track();
    const open = vi.fn(async () => mic);
    const t = control(open);
    t.live();
    await Promise.resolve();
    await Promise.resolve();
    expect(t.mic.state()).toBe("live");
    mic.end();
    expect(t.mic.state()).toBe("none");
    await t.mic.turnOn();
    expect(open).toHaveBeenCalledTimes(2);
  });
});
