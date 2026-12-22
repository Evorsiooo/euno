import { vi } from "vitest";
import { ListenerVoiceClient, type ListenerVoiceStatus } from "../../app/features/voice-listener/model/client";
import type { ListenerJoin, ListenerVoiceDriver } from "../../app/features/voice-listener/model/driver";
import { LISTENER_VOICE_FALLBACK } from "../../app/entities/voice/settings";

/** A listener voice client with a fake server, driver and clock. */
export const join = (provider: string, room: string, expires: number): ListenerJoin => ({
  providerId: provider,
  clientKind: provider,
  endpoint: null,
  token: "t",
  expiresAtUtcMs: expires,
  roomRef: room,
});
export const joined = (j: ListenerJoin) => ({ status: 200, body: { ok: true, status: "joined", join: j } });

export function setup(answers: Array<{ status: number; body: unknown } | "fail">, opts: { beat?: unknown; jitter?: number; random?: number; connectDelay?: boolean; beatStatus?: number; fadeMs?: number } = {}) {
  const jitter = opts.jitter ?? 0;
  let t = 0;
  const timers: Array<{ at: number; fn: () => void; id: number; live: boolean }> = [];
  const log: string[] = [];
  const statuses: ListenerVoiceStatus[] = [];
  const drivers: Record<string, { connects: number; fail: boolean; onClosed: () => void }> = {};
  const loadDriver = async (kind: string): Promise<ListenerVoiceDriver | null> => {
    const state = (drivers[kind] ??= { connects: 0, fail: false, onClosed: () => undefined });
    return {
      connect: async (_j, onClosed) => {
        if (opts.connectDelay) await new Promise((r) => setTimeout(r, 20));
        if (state.fail) throw new Error("x");
        state.connects += 1;
        state.onClosed = onClosed;
        log.push(`connect ${kind}`);
      },
      disconnect: async () => void log.push(`disconnect ${kind}`),
      setVolume: (v) => void log.push(`volume ${kind} ${v}`),
      resumeAudio: async () => void log.push(`resume ${kind}`),
      isAudioBlocked: () => true,
    };
  };
  const queue = [...answers];
  const fetchMock = vi.fn(async (path: string) => {
    log.push(`post ${path}`);
    if (path.endsWith("/heartbeat")) return new Response(JSON.stringify(opts.beat ?? { ok: true, status: "counted" }), { status: opts.beatStatus ?? 200 });
    const next = queue.shift() ?? "fail";
    if (next === "fail") throw new Error("net");
    return new Response(JSON.stringify(next.body), { status: next.status });
  });
  let ids = 0;
  const client = new ListenerVoiceClient({
    channelId: "main",
    settings: () => ({ ...LISTENER_VOICE_FALLBACK, heartbeatIntervalMs: 60_000, renewBeforeExpiryMs: 60_000, retryBaseMs: 1000, retryMaxMs: 8000, recheckMs: 30_000, retryJitterRatio: jitter, switchFadeMs: opts.fadeMs ?? 0 }),
    requestTimeoutSeconds: () => 15,
    loadDriver,
    onStatus: (s) => statuses.push(s),
    fetch: fetchMock as unknown as typeof fetch,
    now: () => t,
    random: () => opts.random ?? 1,
    setTimeout: (fn, ms) => {
      const entry = { at: t + ms, fn, id: ++ids, live: true };
      timers.push(entry);
      return entry.id;
    },
    clearTimeout: (h) => {
      const e = timers.find((x) => x.id === h);
      if (e) e.live = false;
    },
  });
  const advance = async (ms: number) => {
    const target = t + ms;
    for (;;) {
      const due = timers.filter((x) => x.live && x.at <= target).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      due.live = false;
      t = due.at;
      due.fn();
      await flush();
    }
    t = target;
  };
  return { client, log, statuses, drivers, advance, fetchMock };
}
export const flush = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};
