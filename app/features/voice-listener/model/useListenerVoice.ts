import { useEffect, useRef, useState } from "react";
import { useStation } from "../../../entities/station/station";
import { ListenerVoiceClient, type ListenerVoiceStatus } from "./client";
import type { DriverLoader } from "./driver";
import { LISTENER_VOICE_FALLBACK, listenerVoiceFromAnswer, type ListenerVoiceSettings } from "./settings";

/** No provider library is bundled yet, so a join of any kind fails quietly and the status shows "reconnecting" (part B adds the drivers). */
const NO_DRIVERS: DriverLoader = () => Promise.resolve(null);

/**
 * A listener's live voice for one channel. While `enabled`, the client asks to listen, connects, renews, follows switches and
 * sends the "still here" signal; when `enabled` turns false, the page is left or hidden-then-closed (`pagehide`) it leaves. Coming back to
 * a hidden tab asks again. `loadDriver` decides which provider libraries exist in this build; pass a function that does not change
 * between renders (a changed function restarts the client).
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
    let stale = false;
    const client = new ListenerVoiceClient({
      channelId,
      settings: () => settingsRef.current,
      requestTimeoutSeconds: () => timeoutRef.current,
      loadDriver,
      onStatus: (next) => {
        if (!stale) setStatus(next);
      },
    });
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
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", onLeave);
      void client.stop();
      setStatus("off");
    };
  }, [channelId, enabled, loadDriver]);

  return enabled ? status : "off";
}
