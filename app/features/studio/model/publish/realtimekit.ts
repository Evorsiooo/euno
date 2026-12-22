import type { VoiceJoin } from "../../../../entities/voice/join";
import { createTrackAudio } from "../../../../entities/voice/trackAudio";
import { pageAudio, type AudioHost, type Publisher } from "./types";

/**
 * The pieces of `@cloudflare/realtimekit` used to send the DJ's microphone: `init()`, `join()`,
 * `self.enableAudio(customTrack)`, `self` `roomLeft` and `leave()` (read in the 2.2.0 type definitions). `modules` turns
 * the library's log upload off, as for listeners. The others are heard through the `participants.joined` and
 * `audioSubscribed` maps, as in the listener driver; that `joined` leaves out this browser itself is INFERRED. Not yet run against a real RealtimeKit app.
 */
export interface RealtimeKitMapLike {
  toArray(): readonly { readonly audioEnabled: boolean; readonly audioTrack?: MediaStreamTrack | null }[];
  on(event: string, handler: () => void): unknown;
}
export interface RealtimeKitMeetingLike {
  readonly participants: { readonly joined: RealtimeKitMapLike; readonly audioSubscribed: RealtimeKitMapLike };
  join(): Promise<unknown>;
  leave(): Promise<unknown>;
  readonly self: {
    readonly roomState?: string;
    enableAudio(track: MediaStreamTrack): Promise<unknown>;
    on(event: "roomLeft", handler: (payload: { readonly state?: string }) => void): unknown;
  };
}
export interface RealtimeKitModuleLike {
  init(options: Record<string, unknown>): Promise<RealtimeKitMeetingLike>;
}

const INIT_OPTIONS = {
  defaults: { audio: false, video: false },
  modules: { tracing: false, devTools: { logs: false, logLevel: "off" } },
};

export function createRealtimeKitPublisher(lib: RealtimeKitModuleLike, host: AudioHost = pageAudio, makeElement?: () => HTMLMediaElement): Publisher {
  let meeting: RealtimeKitMeetingLike | null = null;
  const audio = createTrackAudio(host, makeElement);
  /** Makes what is played match who is talking in the room now. */
  const hear = (current: RealtimeKitMeetingLike): void => {
    if (meeting !== current) return;
    const live = new Set<string>();
    for (const participant of current.participants.joined.toArray()) {
      const track = participant.audioEnabled ? participant.audioTrack : null;
      if (!track) continue;
      live.add(track.id);
      audio.add(track);
    }
    for (const id of audio.ids()) if (!live.has(id)) audio.remove(id);
  };
  const disconnect = async (): Promise<void> => {
    const current = meeting;
    meeting = null;
    audio.clear();
    await current?.leave().catch(() => undefined);
  };
  return {
    async connect(join: VoiceJoin, mic, onClosed): Promise<void> {
      const next = await lib.init({ authToken: join.token, ...INIT_OPTIONS });
      meeting = next;
      next.self.on("roomLeft", ({ state }) => {
        // "disconnected" means the library is reconnecting by itself.
        if (state !== "disconnected" && meeting === next) onClosed();
      });
      for (const map of [next.participants.joined, next.participants.audioSubscribed]) {
        for (const event of ["participantJoined", "participantLeft", "participantsCleared", "audioUpdate"]) map.on(event, () => hear(next));
      }
      try {
        await next.join();
        // A waiting room would leave the DJ silent for good.
        if (next.self.roomState === "waitlisted") throw new Error("waitlisted");
        await next.self.enableAudio(mic);
        hear(next);
      } catch (error) {
        await disconnect();
        throw error;
      }
    },
    disconnect,
    resumeAudio: () => audio.resume(),
  };
}

export async function loadRealtimeKitPublisher(): Promise<Publisher> {
  const mod = (await import("@cloudflare/realtimekit")) as unknown as { default: RealtimeKitModuleLike };
  return createRealtimeKitPublisher(mod.default);
}
