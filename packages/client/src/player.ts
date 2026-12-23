/**
 * `@euno/client/player`: the station's player without its screens, for another website's own design. It is the
 * built-in player's engine (same clock, crossfades, DJ desk, jingle pads and live voice) wired to a station's
 * public address. Browser only.
 */
import { DEFAULT_CLIENT_REQUEST_TIMEOUT_SECONDS, type ScheduledTimelineItem, type TimelineItem } from "../../../core";
import { field } from "../../../app/entities/session/json";
import { applyScreenTimings } from "../../../app/entities/station/timings";
import { DUCK_FALLBACK, duckSettingsFromAnswer } from "../../../app/entities/voice/duck";
import { LISTENER_VOICE_FALLBACK, listenerVoiceFromAnswer } from "../../../app/entities/voice/settings";
import { browserEngine } from "../../../app/features/player/model/engine";
import { followDesk, followShow, playPad } from "../../../app/features/player/model/followShow";
import { PlaybackSession, type PlayerSnapshot, type PlayerSources } from "../../../app/features/player/model/playbackSession";
import { PLAYER_FALLBACK, playerSettingsFromAnswer, type PlayerSettings } from "../../../app/features/player/model/playerSettings";
import type { TrackInfo } from "../../../app/features/player/model/runtime";
import { tracksFromAnswer } from "../../../app/features/player/model/tracks";
import { ListenerVoiceClient, type ListenerVoiceStatus } from "../../../app/features/voice-listener/model/client";
import { startVoiceDucker } from "../../../app/features/voice-listener/model/duck";
import { loadListenerDriver } from "../../../app/features/voice-listener/model/drivers";
import { stationFetch } from "./stationFetch";

export type { ListenerVoiceStatus, TrackInfo };

export interface EunoPlayerConfig {
  /** The station's address, for example `https://radio.example.com`. */
  readonly baseUrl: string;
  readonly channelId?: string;
  /**
   * Also play the live DJ's voice. The page's address must be in the station's `http.allowedOrigins`, and the
   * voice provider's library comes with it. On by default.
   */
  readonly voice?: boolean;
  readonly fetchImpl?: typeof fetch;
}

export interface EunoPlayerState {
  readonly status: PlayerSnapshot["status"];
  /** The listener asked for sound and has not stopped it. */
  readonly wantsPlay: boolean;
  /** What is heard now: the schedule's track, or the DJ's deck. `null` when unknown or hidden. */
  readonly track: TrackInfo | null;
  readonly next: TrackInfo | null;
  /** A DJ is live (known while playing). */
  readonly live: boolean;
  readonly voice: ListenerVoiceStatus;
  /** The browser holds the voice back until a tap: call `resumeVoice()` from one. */
  readonly voiceBlocked: boolean;
  /** The station asks whether the listener is still there: call `confirmListening()`. */
  readonly idlePrompt: boolean;
}

export interface EunoPlayer {
  /** Call from a tap or click: browsers start no sound otherwise. */
  play(): void;
  pause(): void;
  /** `0` to `1`, for music, pads and voice alike. */
  setVolume(volume: number): void;
  resumeVoice(): Promise<void>;
  confirmListening(): void;
  getState(): EunoPlayerState;
  /** Calls `listener` whenever the state changes. Returns the way to stop. */
  subscribe(listener: () => void): () => void;
  /** Stops all sound, timers and requests. The player cannot be used again. */
  destroy(): void;
}

const IDLE: EunoPlayerState = { status: "idle", wantsPlay: false, track: null, next: null, live: false, voice: "off", voiceBlocked: false, idlePrompt: false };

export function createEunoPlayer(config: EunoPlayerConfig): EunoPlayer {
  const channelId = config.channelId ?? "default";
  const requestSeconds = (): number => settings.requestTimeoutSeconds ?? DEFAULT_CLIENT_REQUEST_TIMEOUT_SECONDS;
  const run = stationFetch(config.baseUrl, requestSeconds, config.fetchImpl);
  const listeners = new Set<() => void>();
  let settings: PlayerSettings = PLAYER_FALLBACK;
  let voiceSettings = LISTENER_VOICE_FALLBACK;
  let duckSettings = DUCK_FALLBACK;
  let session: PlaybackSession | null = null;
  let context: AudioContext | null = null;
  let stopShow: (() => void) | null = null;
  let voice: ListenerVoiceClient | null = null;
  let stopDucker: (() => void) | null = null;
  let voiceStatus: ListenerVoiceStatus = "off";
  let live = false;
  let deskTrack: TrackInfo | null = null;
  let older: ReadonlyMap<string, TrackInfo> = new Map();
  let newer: ReadonlyMap<string, TrackInfo> = new Map();
  let volume = 1;
  let state = IDLE;
  let destroyed = false;
  const settingsRead = new AbortController();

  const info = (item: TimelineItem | null | undefined): TrackInfo | null => (item ? (newer.get(item.trackId) ?? older.get(item.trackId) ?? null) : null);

  const current = (): EunoPlayerState => {
    const blocked = voice?.isAudioBlocked() ?? false;
    const playback = session?.getSnapshot();
    if (playback === undefined) return { ...IDLE, live, voice: voiceStatus, voiceBlocked: blocked };
    return {
      status: playback.status,
      wantsPlay: playback.wantsPlay,
      track: deskTrack ?? info(playback.current),
      next: info(playback.next),
      live,
      voice: voiceStatus,
      voiceBlocked: blocked,
      idlePrompt: playback.idlePrompt,
    };
  };

  const publish = (): void => {
    const next = current();
    if ((Object.keys(next) as (keyof EunoPlayerState)[]).every((key) => next[key] === state[key])) return;
    state = next;
    for (const listener of [...listeners]) listener();
  };

  const sources: PlayerSources = {
    async fetchTimeline(channel, signal, fresh) {
      const response = await run(`/api/timeline?channelId=${encodeURIComponent(channel)}`, { signal, ...(fresh === true ? { cache: "no-cache" as const } : {}) });
      if (response.status !== 200) throw new Error("unavailable");
      const body: unknown = await response.json();
      const items = field(body, "items");
      if (!Array.isArray(items)) throw new Error("unavailable");
      older = newer;
      newer = tracksFromAnswer(body);
      return items as readonly ScheduledTimelineItem[];
    },
    async fetchServerTime(channel, signal) {
      const response = await run(`/api/clock?channelId=${encodeURIComponent(channel)}`, { signal });
      const time = response.status === 200 ? field(await response.json(), "serverTimeUtcMs") : null;
      if (typeof time !== "number") throw new Error("unavailable");
      return time;
    },
  };

  const stopVoice = (): void => {
    stopDucker?.();
    stopDucker = null;
    void voice?.stop();
    voice = null;
    voiceStatus = "off";
    session?.setDuck(1);
    publish();
  };

  const startVoice = (): void => {
    if (config.voice === false || voice !== null) return;
    const client: ListenerVoiceClient = new ListenerVoiceClient({
      channelId,
      settings: () => voiceSettings,
      requestTimeoutSeconds: requestSeconds,
      loadDriver: loadListenerDriver,
      fetch: run,
      onStatus: (next) => {
        if (voice !== client) return;
        voiceStatus = next;
        stopDucker?.();
        stopDucker =
          next === "live"
            ? startVoiceDucker({
                tracks: () => (client.isAudioBlocked() ? [] : client.voiceTracks()),
                settings: () => duckSettings,
                onGain: (gain) => session?.setDuck(gain),
                context: () => context,
              })
            : null;
        if (next !== "live") session?.setDuck(1);
        publish();
      },
    });
    voice = client;
    client.setVolume(volume);
    client.start();
  };

  const stopFollowing = (): void => {
    stopShow?.();
    stopShow = null;
    live = false;
    deskTrack = null;
    stopVoice();
  };

  const startFollowing = (): void => {
    if (stopShow !== null) return;
    const desk = followDesk({
      session: () => session,
      context: () => context,
      onTrack: (track) => {
        deskTrack = track === null ? null : { title: track.title, artist: track.artist, album: "", coverUrl: null };
        publish();
      },
    });
    const stop = followShow({
      channelId,
      fetch: run,
      refresh: () => session?.refreshTimeline(),
      onAnswer: desk.heard,
      onLive: (next) => {
        if (next === live) return;
        live = next;
        if (live) startVoice();
        else stopVoice();
        publish();
      },
      onPad: (pad) => {
        const heard = voice !== null && voiceStatus === "live" && !voice.isAudioBlocked();
        if (pad.onVoice && heard) return;
        const gain = voice !== null && duckSettings.enabled ? duckSettings.musicPercent / 100 : 1;
        setTimeout(() => void playPad(() => session, pad.url, gain, run), desk.waitMs(pad.sentAtUtcMs ?? 0));
      },
    });
    stopShow = () => {
      stop();
      desk.stop();
    };
  };

  const create = (): PlaybackSession => {
    context = new AudioContext();
    const created = new PlaybackSession({
      channelId,
      settings,
      engineProfile: browserEngine(navigator.userAgent, navigator.maxTouchPoints),
      sources,
      page: {
        onWake: (wake) => {
          const onVisible = (): void => {
            if (document.visibilityState === "visible") wake();
          };
          window.addEventListener("online", wake);
          document.addEventListener("visibilitychange", onVisible);
          return () => {
            window.removeEventListener("online", wake);
            document.removeEventListener("visibilitychange", onVisible);
          };
        },
      },
      elements: { A: new Audio(), B: new Audio() },
      context,
      timers: {
        setTimeout: (fn, ms) => window.setTimeout(fn, ms),
        clearTimeout: (id) => window.clearTimeout(id),
        setInterval: (fn, ms) => window.setInterval(fn, ms),
        clearInterval: (id) => window.clearInterval(id),
      },
      monoNow: () => performance.now(),
      random: () => Math.random(),
      canPreservePitch: "preservesPitch" in HTMLMediaElement.prototype,
    });
    created.setVolume(volume);
    // Stopped for any reason (a press, or the "still listening?" rule): stop asking the station about the show.
    created.subscribe(() => {
      if (created.getSnapshot().wantsPlay && !created.machineState().intent.afkPaused) startFollowing();
      else stopFollowing();
      publish();
    });
    return created;
  };

  // The station's own numbers. Until they answer, or if they never do, the starting values are used.
  void run("/api/station-settings", { signal: settingsRead.signal })
    .then(async (response) => {
      if (response.status !== 200) return;
      const body: unknown = await response.json();
      applyScreenTimings(body);
      settings = playerSettingsFromAnswer(body);
      voiceSettings = listenerVoiceFromAnswer(body);
      duckSettings = duckSettingsFromAnswer(body);
      session?.applySettings(settings);
    })
    .catch(() => undefined);

  return {
    play() {
      if (destroyed) return;
      session ??= create();
      void context?.resume();
      session.play();
    },
    pause: () => session?.pause(),
    setVolume(next) {
      volume = Math.min(1, Math.max(0, next));
      session?.setVolume(volume);
      voice?.setVolume(volume);
    },
    resumeVoice: async () => {
      await voice?.resumeAudio().catch(() => undefined);
      publish();
    },
    confirmListening: () => session?.confirmListening(),
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      settingsRead.abort();
      stopFollowing();
      session?.close();
      void context?.close();
      listeners.clear();
    },
  };
}
