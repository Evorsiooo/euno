import type { VoiceJoin } from "../../../../entities/voice/join";
import type { Publisher } from "./types";

/**
 * The pieces of `@cloudflare/realtimekit` used to send the DJ's microphone: `init()`, `join()`,
 * `self.enableAudio(customTrack)`, `self` `roomLeft` and `leave()` (read in the 2.2.0 type definitions). `modules` turns
 * the library's log upload off, as for listeners. Not yet run against a real RealtimeKit app.
 */
export interface RealtimeKitMeetingLike {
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

export function createRealtimeKitPublisher(lib: RealtimeKitModuleLike): Publisher {
  let meeting: RealtimeKitMeetingLike | null = null;
  const disconnect = async (): Promise<void> => {
    const current = meeting;
    meeting = null;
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
      try {
        await next.join();
        // A waiting room would leave the DJ silent for good.
        if (next.self.roomState === "waitlisted") throw new Error("waitlisted");
        await next.self.enableAudio(mic);
      } catch (error) {
        await disconnect();
        throw error;
      }
    },
    disconnect,
  };
}

export async function loadRealtimeKitPublisher(): Promise<Publisher> {
  const mod = (await import("@cloudflare/realtimekit")) as unknown as { default: RealtimeKitModuleLike };
  return createRealtimeKitPublisher(mod.default);
}
