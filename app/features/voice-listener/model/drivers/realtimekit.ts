import type { ListenerJoin, ListenerVoiceDriver } from "../driver";
import { createTrackAudio } from "../../../../entities/voice/trackAudio";

/**
 * The pieces of `@cloudflare/realtimekit` this driver uses. Written from Cloudflare's Core SDK docs and the 2.2.0 type
 * definitions (VERIFIED by reading, 2026-12-21): `RealtimeKitClient.init({ authToken, defaults, modules })`, `join()`,
 * `leave()`, `self` `roomLeft` with a `state`, and the `participants.joined` / `audioSubscribed` maps whose entries carry
 * `audioEnabled` and `audioTrack`. That the default view mode receives audio from recent speakers only is INFERRED from
 * the view-modes page. Nothing here has run against a real RealtimeKit app (UNKNOWN until the real-account run).
 *
 * The library posts its logs, with the page address and device details, to Cloudflare. `modules` turns that off:
 * `logLevel: "off"` stops entries being collected (INFERRED from the 2.2.0 code, not observed on the network).
 */
export interface RealtimeKitParticipantLike {
  readonly audioEnabled: boolean;
  readonly audioTrack?: MediaStreamTrack | null;
}
export interface RealtimeKitMapLike {
  toArray(): readonly RealtimeKitParticipantLike[];
  on(event: string, handler: () => void): unknown;
}
export interface RealtimeKitMeetingLike {
  join(): Promise<unknown>;
  leave(): Promise<unknown>;
  readonly self: {
    readonly roomState?: string;
    on(event: "roomLeft", handler: (payload: { readonly state?: string }) => void): unknown;
  };
  readonly participants: { readonly joined: RealtimeKitMapLike; readonly audioSubscribed: RealtimeKitMapLike };
}
export interface RealtimeKitModuleLike {
  init(options: Record<string, unknown>): Promise<RealtimeKitMeetingLike>;
}

const INIT_OPTIONS = {
  defaults: { audio: false, video: false },
  modules: { tracing: false, devTools: { logs: false, logLevel: "off" } },
};

export function createRealtimeKitDriver(
  lib: RealtimeKitModuleLike,
  host: { append(element: HTMLMediaElement): void },
  makeElement?: () => HTMLMediaElement,
): ListenerVoiceDriver {
  let meeting: RealtimeKitMeetingLike | null = null;
  const audio = createTrackAudio(host, makeElement);
  // Raised by every connect and disconnect, so an older attempt that finishes late knows it was replaced.
  let attempt = 0;
  const leave = async (target: RealtimeKitMeetingLike): Promise<void> => {
    await target.leave().catch(() => undefined);
  };
  /** Makes the playing tracks match what the room says right now. */
  const sync = (current: RealtimeKitMeetingLike): void => {
    const live = new Set<string>();
    for (const participant of current.participants.joined.toArray()) {
      const track = participant.audioEnabled ? participant.audioTrack : null;
      if (!track) continue;
      live.add(track.id);
      audio.add(track);
    }
    for (const id of audio.ids()) if (!live.has(id)) audio.remove(id);
  };
  const drop = (): RealtimeKitMeetingLike | null => {
    attempt += 1;
    const previous = meeting;
    meeting = null;
    audio.clear();
    return previous;
  };
  return {
    async connect(join: ListenerJoin, onClosed: () => void): Promise<void> {
      const previous = drop();
      const mine = attempt;
      if (previous !== null) await leave(previous);
      const next = await lib.init({ authToken: join.token, ...INIT_OPTIONS });
      if (mine !== attempt) return;
      meeting = next;
      const changed = (): void => {
        if (meeting === next) sync(next);
      };
      for (const map of [next.participants.joined, next.participants.audioSubscribed]) {
        for (const event of ["participantJoined", "participantLeft", "participantsCleared", "audioUpdate"]) map.on(event, changed);
      }
      let ended = false;
      let joined = false;
      next.self.on("roomLeft", ({ state }) => {
        // "disconnected" means the library is reconnecting by itself.
        if (state === "disconnected" || meeting !== next || ended) return;
        ended = true;
        // During the join the failure is reported by rejecting, below.
        if (joined) onClosed();
      });
      try {
        await next.join();
        // The room can end while the join is still running: that is a failed join, not a live one.
        if (ended) throw new Error("ended");
        // A waiting room would leave the listener silent for good.
        if (next.self.roomState === "waitlisted") throw new Error("waitlisted");
      } catch (error) {
        if (meeting === next) drop();
        await leave(next);
        throw error;
      }
      // Told to leave while joining: leave this room too.
      if (meeting !== next) {
        await leave(next);
        return;
      }
      joined = true;
      sync(next);
    },
    isAudioBlocked: () => audio.isBlocked(),
    voiceTracks: () => audio.tracks(),
    resumeAudio: () => audio.resume(),
    setVolume: (volume: number) => audio.setVolume(volume),
    async disconnect(): Promise<void> {
      const current = drop();
      if (current !== null) await leave(current);
    },
  };
}

/** Loads `@cloudflare/realtimekit` only when a RealtimeKit join arrives. */
export async function loadRealtimeKitDriver(): Promise<ListenerVoiceDriver> {
  const mod = (await import("@cloudflare/realtimekit")) as unknown as { default: RealtimeKitModuleLike };
  return createRealtimeKitDriver(mod.default, { append: (element) => document.body.appendChild(element) });
}
