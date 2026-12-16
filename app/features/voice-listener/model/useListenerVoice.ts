import { useEffect, useRef, useState } from "react";
import { useStation } from "../../../entities/station/station";
import { ListenerVoiceClient, type ListenerVoiceStatus } from "./client";
import type { DriverLoader } from "./driver";
import { LISTENER_VOICE_FALLBACK, listenerVoiceFromAnswer, type ListenerVoiceSettings } from "./settings";

/** No provider library is bundled yet, so a join of any kind fails quietly and the status shows "reconnecting". */
const NO_DRIVERS: DriverLoader = () => Promise.resolve(null);

/**
 * A listener's live voice for one channel. While `enabled`, the client asks to listen, connects, renews, follows switches and
 * sends the "still here" signal; when `enabled` turns false or the page closes it leaves. Coming back to a hidden tab asks again.
 * `loadDriver` decides which provider libraries exist in this build.
 */
export function useListenerVoice(channelId: string, enabled: boolean, loadDriver: DriverLoader = NO_DRIVERS): ListenerVoiceStatus {
  const [status, setStatus] = useState<ListenerVoiceStatus>("off");
  const station = useStation();
  const timeoutRef = useRef(station.requestTimeoutSeconds);
  timeoutRef.current = station.requestTimeoutSeconds;
  const settingsRef = useRef<ListenerVoiceSettings>(LISTENER_VOICE_FALLBACK);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/station-settings", { credentials: "same-origin", signal: controller.signal })
      .then(async (response) => (response.status === 200 ? listenerVoiceFromAnswer(await response.json().catch(() => null)) : null))
      .then((next) => {
        if (next !== null) settingsRef.current = next;
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const client = new ListenerVoiceClient({
      channelId,
      settings: () => settingsRef.current,
      requestTimeoutSeconds: () => timeoutRef.current,
      loadDriver,
      onStatus: setStatus,
    });
    client.start();
    const onVisible = (): void => {
      if (document.visibilityState === "visible") client.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      void client.stop();
    };
  }, [channelId, enabled, loadDriver]);

  return enabled ? status : "off";
}
