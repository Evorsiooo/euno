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

/** A join is renewed this long before it runs out. */
const RENEW_BEFORE_MS = 30_000;

export function createCall(deps: CallDeps) {
  const { now = Date.now, setTimer = (work, ms) => ((id) => () => clearTimeout(id))(setTimeout(work, ms)) } = deps;
  let state: CallState = { step: "idle" };
  let mic: MediaStreamTrack | null = null;
  let ticket: Ticket | null = null;
  let room: { readonly join: VoiceJoin; readonly publisher: Publisher } | null = null;
  let stopTimer: (() => void) | null = null;
  /** Grows with every start and end, so a late answer from an earlier call is dropped. */
  let run = 0;
  const listeners = new Set<() => void>();

  const set = (next: CallState) => {
    state = next;
    deps.onAir(next.step === "air" && next.connected);
    listeners.forEach((listener) => listener());
  };
  const leaveRoom = () => {
    const old = room;
    room = null;
    void old?.publisher.disconnect().catch(() => undefined);
  };
  const end = (next: CallState) => {
    run += 1;
    stopTimer?.();
    leaveRoom();
    mic?.stop();
    mic = null;
    ticket = null;
    set(next);
  };

  const connect = async (mine: number, held: Ticket): Promise<void> => {
    const join = await deps.join(held);
    if (run !== mine || join === null || mic === null) return;
    const publisher = await deps.loadPublisher(join.clientKind).catch(() => null);
    if (run !== mine || publisher === null) return;
    leaveRoom();
    const next = { join, publisher };
    room = next;
    try {
      await publisher.connect(join, mic, () => {
        if (room === next) leaveRoom();
      });
    } catch {
      if (room === next) room = null;
    }
    if (run !== mine) void publisher.disconnect().catch(() => undefined);
  };

  const onAir = async (mine: number, held: Ticket, found: Mine): Promise<void> => {
    if (mic !== null) mic.enabled = !found.muted;
    const moved = room !== null && found.providerId !== null && found.providerId !== room.join.providerId;
    if (room === null || moved || now() >= room.join.expiresAtUtcMs - RENEW_BEFORE_MS) await connect(mine, held);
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
