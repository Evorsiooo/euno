import { withBotCheck, type BotCheckHeaders } from "../../../entities/bot-check/botCheck";
import { field } from "../../../entities/session/json";
import { readJoin } from "../../../entities/voice/join";
import { requestLimit } from "../../../entities/session/requestLimit";
import { canFade, startCrossfade } from "./crossfade";
import type { DriverLoader, ListenerJoin, ListenerVoiceDriver } from "./driver";
import type { ListenerVoiceSettings } from "../../../entities/voice/settings";

/**
 * What the listener sees: `off` no live voice; `paused` voice allowance used up (music goes on); `connecting` asking or
 * joining; `live` connected; `reconnecting` the connection dropped and the client is trying again.
 */
export type ListenerVoiceStatus = "off" | "paused" | "connecting" | "live" | "reconnecting";

export type ListenerVoiceDeps = {
  readonly channelId: string;
  readonly settings: () => ListenerVoiceSettings;
  /** The station's request time limit, in seconds, for each ask. */
  readonly requestTimeoutSeconds: () => number;
  readonly loadDriver: DriverLoader;
  readonly onStatus: (status: ListenerVoiceStatus) => void;
  /** Whether a live show is running, with or without voice. */
  readonly onShow?: (live: boolean) => void;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
  readonly random?: () => number;
  readonly setTimeout?: (fn: () => void, ms: number) => unknown;
  readonly clearTimeout?: (handle: unknown) => void;
};

type Answer = { readonly kind: "off" } | { readonly kind: "paused" } | { readonly kind: "joined"; readonly join: ListenerJoin } | { readonly kind: "failed" };

/** Reads the answer of `POST /api/voice/listen`. Anything unexpected is a failure. Exported for tests. */
export function listenAnswer(status: number, body: unknown): Answer {
  if (status !== 200 || field(body, "ok") !== true) return { kind: "failed" };
  const state = field(body, "status");
  if (state === "off") return { kind: "off" };
  if (state === "paused") return { kind: "paused" };
  if (state !== "joined") return { kind: "failed" };
  const join = readJoin(field(body, "join"));
  return join === null ? { kind: "failed" } : { kind: "joined", join };
}

/** The longest wait a browser timer holds. */
const MAX_TIMER_MS = 2_147_483_647;

/**
 * When to ask again for a join that runs out in `untilExpiryMs`: `beforeMs` ahead of the end, and no sooner than the
 * ask-again wait. A short join is renewed half way, but never sooner than half that wait: a fast clock on the device
 * makes every join look short, and must not turn renewal into a loop of asks.
 */
export function renewalWaitMs(untilExpiryMs: number, beforeMs: number, recheckMs: number): number {
  const floor = untilExpiryMs > 0 ? Math.min(recheckMs, Math.max(recheckMs / 2, untilExpiryMs / 2)) : recheckMs;
  return Math.min(MAX_TIMER_MS, Math.max(floor, untilExpiryMs - beforeMs));
}

/**
 * Keeps one listener's live voice going: asks to listen, connects the provider's driver, asks again before the join runs
 * out, follows a provider switch (connects the new room first, then leaves the old one), sends the "still here" signal
 * while connected, and backs off after a failure. Music never depends on it: a failure only changes the status.
 */
export class ListenerVoiceClient {
  private status: ListenerVoiceStatus = "off";
  private running = false;
  /** Grows on every start and stop, so a late answer from an earlier run is dropped. */
  private generation = 0;
  private failures = 0;
  private current: { readonly join: ListenerJoin; readonly driver: ListenerVoiceDriver } | null = null;
  private askTimer: unknown = null;
  private beatTimer: unknown = null;
  /** Identifies the running heartbeat chain; an older chain that finishes late sees a new token and stops. */
  private beatToken = 0;
  /** The generation whose ask is running now. Only one ask runs at a time. */
  private busy: number | null = null;
  private askedAtMs = -Infinity;
  private abort: AbortController | null = null;
  /** The listener's voice volume, `0` to `1`, given to every driver. */
  private volume = 1;
  /** Ends a crossfade that is still running: the old room is left at once. */
  private endFade: (() => Promise<void>) | null = null;

  constructor(private readonly deps: ListenerVoiceDeps) {}

  get currentStatus(): ListenerVoiceStatus {
    return this.status;
  }

  /** Starts listening for live voice. Calling it again while running does nothing. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.generation += 1;
    this.failures = 0;
    this.setStatus("connecting");
    void this.ask(this.generation);
  }

  /** Leaves and stops every timer. Safe to call twice. */
  async stop(): Promise<void> {
    this.running = false;
    this.generation += 1;
    this.cancelTimers();
    this.abort?.abort();
    this.abort = null;
    const mine = this.generation;
    await this.leave();
    // Started again while leaving: the new run says what the status is.
    if (mine === this.generation) this.setStatus("off");
  }

  /** Asks again now (the tab came back). Does nothing while stopped, while an ask is running, or just after one. */
  refresh(): void {
    if (!this.running || this.busy === this.generation || this.clockMs() - this.askedAtMs < this.deps.settings().recheckMs) return;
    this.cancelAsk();
    void this.ask(this.generation);
  }

  /** Sets the voice volume now and for every later connection. */
  setVolume(volume: number): void {
    this.volume = volume;
    this.current?.driver.setVolume?.(volume);
  }

  /** The voice tracks being played now. */
  voiceTracks(): readonly MediaStreamTrack[] {
    return this.current?.driver.voiceTracks?.() ?? [];
  }

  /** Whether the browser is blocking the voice until the listener taps. */
  isAudioBlocked(): boolean {
    return this.current?.driver.isAudioBlocked?.() ?? false;
  }

  /** Call from a tap: starts voice the browser blocked. */
  async resumeAudio(): Promise<void> {
    await this.current?.driver.resumeAudio?.();
  }

  private clockMs(): number {
    return (this.deps.now ?? Date.now)();
  }

  private setStatus(next: ListenerVoiceStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.deps.onStatus(next);
  }

  private timeout(fn: () => void, ms: number): unknown {
    return (this.deps.setTimeout ?? setTimeout)(fn, ms);
  }

  private clear(handle: unknown): void {
    (this.deps.clearTimeout ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>)))(handle);
  }

  private cancelAsk(): void {
    if (this.askTimer !== null) this.clear(this.askTimer);
    this.askTimer = null;
  }

  private cancelTimers(): void {
    this.cancelAsk();
    if (this.beatTimer !== null) this.clear(this.beatTimer);
    this.beatTimer = null;
  }

  private scheduleAsk(generation: number, ms: number): void {
    this.cancelAsk();
    this.askTimer = this.timeout(() => {
      this.askTimer = null;
      void this.ask(generation);
    }, ms);
  }

  private retryDelay(): number {
    const { retryBaseMs, retryMaxMs, retryJitterRatio } = this.deps.settings();
    const wait = Math.min(retryMaxMs, retryBaseMs * 2 ** Math.max(0, this.failures - 1));
    const random = this.deps.random ?? Math.random;
    // Spread listeners out so a provider that comes back is not hit by all of them at once.
    return Math.round(wait * (1 - retryJitterRatio * random()));
  }

  private async post(path: string, signal: AbortSignal): Promise<{ status: number; body: unknown } | null> {
    const send = async (extra: BotCheckHeaders): Promise<Response> => {
      const limit = requestLimit(signal, this.deps.requestTimeoutSeconds());
      try {
        const response = await (this.deps.fetch ?? fetch)(path, {
          method: "POST",
          headers: { "content-type": "application/json", ...extra },
          body: JSON.stringify({ channelId: this.deps.channelId }),
          credentials: "same-origin",
          signal: limit.signal,
        });
        // Read inside the time limit, so a stalled answer cannot hang the ask.
        const text = await response.text();
        return new Response(text === "" ? null : text, { status: response.status });
      } finally {
        limit.done();
      }
    };
    try {
      const response = await withBotCheck(send, signal);
      return { status: response.status, body: await response.json().catch(() => null) };
    } catch {
      return null;
    }
  }

  private async ask(generation: number): Promise<void> {
    if (!this.running || generation !== this.generation || this.busy === generation) return;
    this.busy = generation;
    this.askedAtMs = this.clockMs();
    try {
      await this.runAsk(generation);
    } finally {
      if (this.busy === generation) this.busy = null;
    }
  }

  private async runAsk(generation: number): Promise<void> {
    this.abort?.abort();
    const controller = new AbortController();
    this.abort = controller;
    const reply = await this.post("/api/voice/listen", controller.signal);
    if (!this.running || generation !== this.generation) return;
    const answer = reply === null ? ({ kind: "failed" } as const) : listenAnswer(reply.status, reply.body);
    const { recheckMs } = this.deps.settings();
    this.noteShow(answer, reply?.body);
    if (answer.kind === "off" || answer.kind === "paused") {
      this.failures = 0;
      await this.leave();
      if (generation !== this.generation) return;
      this.setStatus(answer.kind);
      this.scheduleAsk(generation, recheckMs);
      return;
    }
    if (answer.kind === "failed") {
      this.failed(generation);
      return;
    }
    await this.useJoin(answer.join, generation);
  }

  /** A failed ask says nothing either way. */
  private noteShow(answer: Answer, body: unknown): void {
    if (answer.kind !== "failed") this.deps.onShow?.(answer.kind !== "off" || field(body, "show") === true);
  }

  private failed(generation: number): void {
    // Keep a working connection through a failed renewal; only a listener with nothing connected is "reconnecting".
    if (this.current === null) this.setStatus("reconnecting");
    this.failures += 1;
    this.scheduleAsk(generation, this.retryDelay());
  }

  /** Connects a room that is not the current one, then leaves the old one. Returns false when it failed or the run was stopped. */
  private async switchTo(join: ListenerJoin, generation: number): Promise<boolean> {
    const driver = await this.deps.loadDriver(join.clientKind).catch(() => null);
    if (generation !== this.generation) return false;
    if (driver === null) {
      this.failed(generation);
      return false;
    }
    // RealtimeKit does not properly hold two rooms on one page, so there the old one is left first.
    if (this.current?.join.clientKind === "cloudflare-realtimekit" && join.clientKind === "cloudflare-realtimekit") await this.leave();
    if (generation !== this.generation) return false;
    const previous = this.current;
    const fadeMs = await this.prepareFade(driver);
    try {
      await driver.connect(join, () => this.closedByItself(driver, generation));
    } catch {
      await driver.disconnect().catch(() => undefined);
      if (generation === this.generation) this.failed(generation);
      return false;
    }
    if (generation !== this.generation) {
      await driver.disconnect().catch(() => undefined);
      return false;
    }
    this.current = { join, driver };
    // The new room is up before the old one is left, so a switch has no silent gap on the listener's side.
    await this.takeOver(previous?.driver ?? null, driver, fadeMs);
    return generation === this.generation;
  }

  private async useJoin(join: ListenerJoin, generation: number): Promise<void> {
    const held = this.current;
    if (held !== null && held.join.providerId === join.providerId && held.join.roomRef === join.roomRef) {
      this.current = { join, driver: held.driver };
    } else if (!(await this.switchTo(join, generation))) {
      return;
    }
    this.setStatus("live");
    this.startBeat(generation);
    const { renewBeforeExpiryMs, recheckMs } = this.deps.settings();
    this.scheduleAsk(generation, renewalWaitMs(join.expiresAtUtcMs - this.clockMs(), renewBeforeExpiryMs, recheckMs));
  }

  /** Ends an earlier fade and starts the new room silent when it will fade in. Returns how long the fade is; 0 for none. */
  private async prepareFade(next: ListenerVoiceDriver): Promise<number> {
    await this.endFade?.();
    const fadeMs = this.current === null || !canFade() ? 0 : this.deps.settings().switchFadeMs;
    next.setVolume?.(fadeMs > 0 ? 0 : this.volume);
    return fadeMs;
  }

  /** Leaves the old room: faded out under the new one, or at once. */
  private async takeOver(from: ListenerVoiceDriver | null, to: ListenerVoiceDriver, fadeMs: number): Promise<void> {
    if (from !== null && fadeMs > 0) {
      this.endFade = startCrossfade({ from, to, fadeMs, volume: () => this.volume, setTimeout: (fn, ms) => this.timeout(fn, ms), clearTimeout: (handle) => this.clear(handle) });
      return;
    }
    to.setVolume?.(this.volume);
    await from?.disconnect().catch(() => undefined);
  }

  private closedByItself(driver: ListenerVoiceDriver, generation: number): void {
    if (!this.running || generation !== this.generation || this.current?.driver !== driver) return;
    this.current = null;
    this.stopBeat();
    this.setStatus("reconnecting");
    // Not reset: a connection that keeps dropping must back off. A heartbeat that goes through resets it.
    this.failures += 1;
    this.scheduleAsk(generation, this.retryDelay());
  }

  private async leave(): Promise<void> {
    this.stopBeat();
    const connected = this.current;
    this.current = null;
    await this.endFade?.();
    if (connected !== null) await connected.driver.disconnect().catch(() => undefined);
  }

  private stopBeat(): void {
    this.beatToken += 1;
    if (this.beatTimer !== null) this.clear(this.beatTimer);
    this.beatTimer = null;
  }

  private startBeat(generation: number): void {
    if (this.beatTimer !== null) return;
    const token = ++this.beatToken;
    const alive = (): boolean => this.running && generation === this.generation && token === this.beatToken && this.current !== null;
    const tick = (): void => {
      this.beatTimer = this.timeout(() => {
        void this.beat(generation, alive).finally(() => {
          if (alive()) tick();
        });
      }, this.deps.settings().heartbeatIntervalMs);
    };
    tick();
  }

  private async beat(generation: number, alive: () => boolean): Promise<void> {
    const controller = new AbortController();
    const reply = await this.post("/api/voice/heartbeat", controller.signal);
    if (!alive()) return;
    // A signal the server did not take: ask again, which either renews the join or starts the back-off.
    if (reply === null || reply.status !== 200) return this.refreshAfterOff(generation);
    // A connection that stayed up long enough to send a signal is a working one: the next drop starts from the short wait.
    this.failures = 0;
    // "off": the show ended. "paused": no allowance is left for listeners. Stop counting and ask again.
    const status = field(reply.body, "status");
    if (status === "off" || status === "paused") {
      this.stopBeat();
      this.refreshAfterOff(generation);
      return;
    }
    // The show moved to another provider: follow now, not when this join runs out.
    const providerId = field(reply.body, "providerId");
    if (typeof providerId === "string" && providerId !== this.current?.join.providerId) this.refreshAfterOff(generation);
  }

  private refreshAfterOff(generation: number): void {
    this.cancelAsk();
    void this.ask(generation);
  }
}
