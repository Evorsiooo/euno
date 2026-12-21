import type { CommandBody, Lease, StudioApi } from "./api";

/** Why the last action did not work, or why the show ended. The screen chooses the words. */
export type StudioProblem = "other_dj" | "failed" | "lost" | null;

export type StudioState =
  | { readonly phase: "off"; readonly problem: StudioProblem }
  | { readonly phase: "starting" }
  | {
      readonly phase: "live";
      readonly sinceMs: number;
      /** While the server cannot be reached: when the lease runs out and the music takes over. */
      readonly reconnectUntilMs: number | null;
      readonly ending: boolean;
      /** The last command was not applied. */
      readonly commandFailed: boolean;
    };

/** What survives a reload of the tab: only that this tab was live, and since when. */
export interface Remembered {
  read(): number | null;
  write(sinceMs: number | null): void;
}

export interface StudioSessionOptions {
  readonly api: StudioApi;
  readonly remembered: Remembered;
  readonly now?: () => number;
  readonly setTimer?: (work: () => void, ms: number) => () => void;
}

type Running = { epoch: number; sessionId: string; expiresAtMs: number };

const defaultTimer = (work: () => void, ms: number) => {
  const id = setTimeout(work, ms);
  return () => clearTimeout(id);
};

/**
 * The DJ's live show in this tab. It holds the channel's lease, renews it, sends commands one at a
 * time in the order they were asked for, and says when the show is lost. It lives outside any
 * screen, so moving between pages does not end a show.
 */
export function createStudioSession(options: StudioSessionOptions) {
  const { api, remembered, now = Date.now, setTimer = defaultTimer } = options;
  let state: StudioState = { phase: "off", problem: null };
  let running: Running | null = null;
  let stopTimer: (() => void) | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();

  const set = (next: StudioState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  const patch = (change: Partial<Extract<StudioState, { phase: "live" }>>) => {
    if (state.phase === "live") set({ ...state, ...change });
  };
  const finish = (problem: StudioProblem) => {
    stopTimer?.();
    stopTimer = null;
    running = null;
    remembered.write(null);
    set({ phase: "off", problem });
  };
  /** Renew half way through what is left, so one failed try still leaves time for another. */
  const schedule = (show: Running) => {
    stopTimer?.();
    stopTimer = setTimer(() => void renew(show), Math.max(1_000, (show.expiresAtMs - now()) / 2));
  };
  const renew = async (show: Running): Promise<void> => {
    const askedAt = now();
    const answer = await api.renew();
    if (running !== show) return;
    if (answer.status === "held" && answer.lease.epoch === show.epoch) {
      show.expiresAtMs = askedAt + answer.lease.ttlSeconds * 1000;
      patch({ reconnectUntilMs: null });
      schedule(show);
      return;
    }
    if (answer.status === "held" || answer.status === "taken" || now() >= show.expiresAtMs) {
      finish("lost");
      return;
    }
    patch({ reconnectUntilMs: show.expiresAtMs });
    schedule(show);
  };
  const begin = (lease: Lease, sessionId: string, askedAt: number, sinceMs: number) => {
    running = { epoch: lease.epoch, sessionId, expiresAtMs: askedAt + lease.ttlSeconds * 1000 };
    remembered.write(sinceMs);
    set({ phase: "live", sinceMs, reconnectUntilMs: null, ending: false, commandFailed: false });
    schedule(running);
  };

  const goLive = async (mode: "voice_over_autodj" | "dj_desk"): Promise<void> => {
    if (state.phase !== "off") return;
    set({ phase: "starting" });
    const askedAt = now();
    const answer = await api.acquire();
    if (answer.status !== "held") {
      set({ phase: "off", problem: answer.status === "taken" ? "other_dj" : "failed" });
      return;
    }
    const started = await api.command(answer.lease.epoch, null, { type: "broadcast.start", payload: { mode } });
    if (started.status !== "ok") {
      await api.release();
      set({ phase: "off", problem: "failed" });
      return;
    }
    begin(answer.lease, started.sessionId, askedAt, now());
  };

  /** Sends one command after those before it. True when the server applied it. */
  const run = (command: CommandBody): Promise<boolean> => {
    const show = running;
    const next = queue.then(async () => {
      if (show === null || running !== show) return false;
      const answer = await api.command(show.epoch, show.sessionId, command);
      if (running !== show) return false;
      if (answer.status === "lost") finish("lost");
      else patch({ commandFailed: answer.status !== "ok" });
      return answer.status === "ok";
    });
    queue = next.catch(() => false);
    return next;
  };

  return {
    state: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    goLive,
    run,
    /** Ends the show. If the server cannot be told, the show stays live here so the DJ can try again. */
    async end(): Promise<void> {
      if (state.phase !== "live" || state.ending) return;
      patch({ ending: true });
      const ended = await run({ type: "broadcast.end", payload: { reason: "host_ended" } });
      if (!ended) {
        patch({ ending: false });
        return;
      }
      await api.release();
      finish(null);
    },
    /** An admin ends the other DJ's show, then goes live. */
    async takeOver(mode: "voice_over_autodj" | "dj_desk"): Promise<void> {
      if (state.phase !== "off") return;
      if (await api.release(true)) await goLive(mode);
      else set({ phase: "off", problem: "failed" });
    },
    /** After a reload: carries on if this tab was live and the show is still ours. */
    async resume(): Promise<void> {
      const sinceMs = remembered.read();
      if (sinceMs === null || state.phase !== "off") return;
      set({ phase: "starting" });
      const sessionId = await api.liveSessionId();
      const askedAt = now();
      const answer = sessionId === null ? null : await api.acquire();
      if (sessionId !== null && answer?.status === "held") begin(answer.lease, sessionId, askedAt, sinceMs);
      else finish("lost");
    },
  };
}

export type StudioSession = ReturnType<typeof createStudioSession>;
