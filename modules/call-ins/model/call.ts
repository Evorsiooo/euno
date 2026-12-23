/**
 * One caller's call, from the microphone question to the end. It asks the server every few seconds how things stand,
 * joins the show's voice room when put on air, follows the show to another voice service, and lets go of the microphone
 * the moment the call is over.
 */
import type { PublisherLoader, Publisher } from "../../../app/entities/voice/publish/types";
import type { VoiceJoin } from "../../../app/entities/voice/join";
import type { Mine, Ticket } from "./api";

export type CallState =
  | { readonly step: "idle"; readonly trouble?: "mic" | "refused" }
  | { readonly step: "asking" }
  | { readonly step: "waiting" }
  | { readonly step: "air"; readonly muted: boolean; readonly connected: boolean }
  | { readonly step: "over" };

export type CallDeps = {
  readonly microphone: () => Promise<MediaStreamTrack>;
  readonly ask: (name: string, signal: AbortSignal) => Promise<Ticket | null>;
  readonly mine: (ticket: Ticket) => Promise<Mine | null>;
  readonly join: (ticket: Ticket) => Promise<VoiceJoin | null>;
  readonly leave: (ticket: Ticket) => void;
  readonly loadPublisher: PublisherLoader;
  readonly onAir: (speaking: boolean) => void;
  readonly now?: () => number;
  readonly setTimer?: (work: () => void, ms: number) => () => void;
};

export function createCall(deps: CallDeps) {
  const { now = Date.now, setTimer = (work, ms) => ((id) => () => clearTimeout(id))(setTimeout(work, ms)) } = deps;
  let state: CallState = { step: "idle" };
  let mic: MediaStreamTrack | null = null;
  let ticket: Ticket | null = null;
  let room: { readonly join: VoiceJoin; readonly publisher: Publisher; readonly track: MediaStreamTrack } | null = null;
  let stopTimer: (() => void) | null = null;
  /** Grows with every start and end, so a late answer from an earlier call is dropped. */
  let run = 0;
  /** Connections that failed in a row, and how many looks to sit out before the next try. */
  let failures = 0;
  let sitOut = 0;
  /** The last look said muted. The voice service may have dropped the sound, so the next unmute joins again. */
  let wasMuted = false;
  const listeners = new Set<() => void>();

  const set = (next: CallState) => {
    state = next;
    deps.onAir(next.step === "air" && next.connected);
    listeners.forEach((listener) => listener());
  };
  const leaveRoom = () => {
    const old = room;
    room = null;
    old?.track.stop();
    void old?.publisher.disconnect().catch(() => undefined);
  };
  const end = (next: CallState) => {
    run += 1;
    stopTimer?.();
    leaveRoom();
    mic?.stop();
    mic = null;
    ticket = null;
    failures = 0;
    sitOut = 0;
    wasMuted = false;
    set(next);
  };

  /** Each failure in a row waits one look longer than the one before. */
  const failed = () => {
    failures += 1;
    sitOut = failures;
  };

  const connect = async (mine: number, held: Ticket): Promise<void> => {
    const join = await deps.join(held);
    if (run !== mine || mic === null) return;
    if (join === null) return failed();
    // The same join again means there is nothing newer to move to.
    if (room?.join.token === join.token) return;
    const publisher = await deps.loadPublisher(join.clientKind).catch(() => null);
    if (run !== mine) return;
    if (publisher === null) return failed();
    leaveRoom();
    // A copy is sent: a voice library may stop the track it was given when the service takes away the right to send.
    const track = mic.clone();
    track.enabled = mic.enabled;
    const next = { join, publisher, track };
    room = next;
    try {
      await publisher.connect(join, track, () => {
        if (room === next) leaveRoom();
      });
      failures = 0;
    } catch {
      track.stop();
      if (room === next) room = null;
      failed();
    }
    if (run !== mine) void publisher.disconnect().catch(() => undefined);
  };

  const onAir = async (mine: number, held: Ticket, found: Mine): Promise<void> => {
    if (wasMuted && !found.muted) leaveRoom();
    wasMuted = found.muted;
    if (mic !== null) mic.enabled = !found.muted;
    if (room !== null) room.track.enabled = !found.muted;
    const moved = room !== null && found.providerId !== null && found.providerId !== room.join.providerId;
    const due = room === null || moved || now() >= room.join.expiresAtUtcMs - held.renewBeforeSeconds * 1_000;
    if (sitOut > 0) sitOut -= 1;
    else if (due) await connect(mine, held);
    if (run === mine) set({ step: "air", muted: found.muted, connected: room !== null });
  };

  const look = async (mine: number, held: Ticket): Promise<void> => {
    const found = await deps.mine(held);
    if (run !== mine) return;
    if (found?.status === "ended") return end({ step: "over" });
    if (found?.status === "air") await onAir(mine, held, found);
    if (run === mine) stopTimer = setTimer(() => void look(mine, held), held.pollSeconds * 1_000);
  };

  return {
    state: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Asks for the microphone first, so a caller who says no never joins the queue. */
    async start(name: string): Promise<void> {
      end({ step: "asking" });
      const mine = run;
      const track = await deps.microphone().catch(() => null);
      if (run !== mine) return track?.stop();
      if (track === null) return end({ step: "idle", trouble: "mic" });
      mic = track;
      const held = await deps.ask(name, new AbortController().signal).catch(() => null);
      if (run !== mine) {
        if (held !== null) deps.leave(held);
        return;
      }
      if (held === null) return end({ step: "idle", trouble: "refused" });
      ticket = held;
      set({ step: "waiting" });
      await look(mine, held);
    },
    /** The caller leaves, or the block goes away. */
    hangUp(): void {
      if (ticket !== null) deps.leave(ticket);
      end({ step: "idle" });
    },
  };
}
