import { timedFetch } from "../../../entities/station/stationFetch";
import { useCallback, useEffect, useRef, useState } from "react";
import { useStation } from "../../../entities/station/station";
import { ListenerVoiceClient, type ListenerVoiceStatus } from "./client";
import type { DriverLoader } from "./driver";
import { startVoiceDucker } from "./duck";
import { DUCK_FALLBACK, duckSettingsFromAnswer, type DuckSettings } from "../../../entities/voice/duck";
import { LISTENER_VOICE_FALLBACK, listenerVoiceFromAnswer, type ListenerVoiceSettings } from "../../../entities/voice/settings";

export type ListenerVoice = {
  readonly status: ListenerVoiceStatus;
  /** Whether a live show is running as far as the last answer said. */
  readonly showLive: boolean;
  /** Whether the browser is blocking the voice until a tap. Read at render time. */
  readonly isBlocked: () => boolean;
  /** How much of the music to leave under a jingle, as the station set it for voice. */
  readonly musicUnderPad: () => number;
  /** Call from a tap. */
  readonly resume: () => void;
};

/** Where the player takes the level to leave the music at, and the audio context to measure in. */
export type VoiceDuckPort = { readonly onGain: (gain: number) => void; readonly context: () => AudioContext | null };

/**
 * A listener's live voice for one channel. While `enabled`, the client asks to listen, connects, renews, follows switches and
 * sends the "still here" signal; when `enabled` turns false, the page is left or hidden-then-closed (`pagehide`) it leaves. Coming back to
 * a hidden tab asks again. `volume` is `0` to `1`. `loadDriver` decides which provider libraries exist in this build; pass a
 * function that does not change between renders (a changed function restarts the client).
 */
export function useListenerVoice(channelId: string, enabled: boolean, loadDriver: DriverLoader, volume: number, duck?: VoiceDuckPort): ListenerVoice {
  const [status, setStatus] = useState<ListenerVoiceStatus>("off");
  const [showLive, setShowLive] = useState(false);
  const station = useStation();
  const timeoutRef = useRef(station.requestTimeoutSeconds);
  timeoutRef.current = station.requestTimeoutSeconds;
  const settingsRef = useRef<ListenerVoiceSettings>(LISTENER_VOICE_FALLBACK);
  const duckRef = useRef<DuckSettings>(DUCK_FALLBACK);
  const clientRef = useRef<ListenerVoiceClient | null>(null);
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  // The settings are read the first time voice is wanted, not on every page load.
  const wanted = useRef(false);
  wanted.current ||= enabled;
  const everWanted = wanted.current;

  useEffect(() => {
    clientRef.current?.setVolume(volume);
  }, [volume]);

  useEffect(() => {
    if (!everWanted) return;
    const controller = new AbortController();
    timedFetch("/api/station-settings", { credentials: "same-origin", signal: controller.signal })
      .then(async (response) => {
        if (response.status !== 200) return;
        const body: unknown = await response.json().catch(() => null);
        settingsRef.current = listenerVoiceFromAnswer(body);
        duckRef.current = duckSettingsFromAnswer(body);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [everWanted]);

  useEffect(() => {
    if (!enabled) return;
    let stale = false;
    const client = new ListenerVoiceClient({
      channelId,
      settings: () => settingsRef.current,
      requestTimeoutSeconds: () => timeoutRef.current,
      loadDriver,
      onStatus: (next) => {
        if (!stale) setStatus(next);
      },
      onShow: (live) => {
        if (!stale) setShowLive(live);
      },
    });
    client.setVolume(volumeRef.current);
    clientRef.current = client;
    // A client that was stopped must not change the shown status: its late "off" would overwrite a newer client's.
    client.start();
    const onVisible = (): void => {
      if (document.visibilityState === "visible") client.refresh();
    };
    // A page kept for the back button (`persisted`) may return, so only a real leave stops the client.
    const onLeave = (event: PageTransitionEvent): void => {
      if (!event.persisted) void client.stop();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pagehide", onLeave);
    return () => {
      stale = true;
      clientRef.current = null;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", onLeave);
      void client.stop();
      setStatus("off");
      setShowLive(false);
    };
  }, [channelId, enabled, loadDriver]);

  const live = enabled && status === "live";
  useEffect(() => {
    if (!live || duck === undefined) return;
    // A voice the browser is holding back lowers nothing.
    const tracks = () => (clientRef.current?.isAudioBlocked() === false ? clientRef.current.voiceTracks() : []);
    return startVoiceDucker({ tracks, settings: () => duckRef.current, onGain: duck.onGain, context: duck.context });
  }, [live, duck]);

  const isBlocked = useCallback(() => clientRef.current?.isAudioBlocked() ?? false, []);
  const resume = useCallback(() => void clientRef.current?.resumeAudio().catch(() => undefined), []);
  const musicUnderPad = useCallback(() => (duckRef.current.enabled ? duckRef.current.musicPercent / 100 : 1), []);
  return { status: enabled ? status : "off", showLive: enabled && showLive, isBlocked, resume, musicUnderPad };
}
