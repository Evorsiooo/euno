import { useCallback, useEffect, useRef, useState } from "react";
import { useStation } from "../../../entities/station/station";
import { requestLimit } from "../../../entities/session/requestLimit";
import { EMBED_FALLBACK, embedFromAnswer, viewFromAnswer, type EmbedSettings, type NowPlayingView } from "./embedModel";

export type EmbedState =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly view: NowPlayingView };

/**
 * Reads the frame's settings once, then asks the now-playing route every `pollIntervalSeconds` while the frame is visible
 * (a hidden frame asks nothing, and asks again as soon as it shows). One request at a time; leaving cancels it. After a failed
 * ask the last good answer stays; with no good answer yet the frame shows the error state until "Try again".
 */
export function useEmbed(): { readonly state: EmbedState; readonly settings: EmbedSettings; readonly settled: boolean; readonly answered: boolean; readonly retry: () => void } {
  const station = useStation();
  const [settings, setSettings] = useState<EmbedSettings>(EMBED_FALLBACK);
  const [state, setState] = useState<EmbedState>({ status: "loading" });
  const [round, setRound] = useState(0);
  const [settled, setSettled] = useState(false);
  // The settings read is over, whether or not it worked.
  const [answered, setAnswered] = useState(false);
  const timeout = useRef(station.requestTimeoutSeconds);
  timeout.current = station.requestTimeoutSeconds;

  useEffect(() => {
    const controller = new AbortController();
    const limit = requestLimit(controller.signal, timeout.current);
    fetch("/api/station-settings", { credentials: "omit", signal: limit.signal })
      .then(async (response) => (response.status === 200 ? embedFromAnswer(await response.json().catch(() => null)) : null))
      .then((next) => {
        if (next === null || controller.signal.aborted) return;
        setSettings(next);
        setSettled(true);
      })
      .catch(() => undefined)
      .finally(() => {
        limit.done();
        if (!controller.signal.aborted) setAnswered(true);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    // Answers in a row that found nothing on air: each doubles the wait, so a frame left open off air costs next to nothing.
    let offAir = 0;
    const schedule = () => {
      if (stopped || document.visibilityState === "hidden") return;
      const longest = Math.max(settings.pollIntervalSeconds, settings.offAirPollMaxSeconds);
      timer = setTimeout(ask, Math.min(settings.pollIntervalSeconds * 2 ** Math.max(0, offAir - 1), longest) * 1000);
    };
    const ask = () => {
      if (stopped) return;
      controller?.abort();
      const own = new AbortController();
      controller = own;
      const limit = requestLimit(own.signal, timeout.current);
      fetch("/api/now-playing", { credentials: "omit", signal: limit.signal })
        .then(async (response) => (response.status === 200 ? viewFromAnswer(await response.json().catch(() => null)) : null))
        .then((view) => {
          if (own.signal.aborted) return;
          if (view !== null) offAir = view.mode === "offline" ? Math.min(offAir + 1, 20) : 0;
          if (view !== null) setState({ status: "ready", view });
          else setState((old) => (old.status === "ready" ? old : { status: "error" }));
        })
        .catch(() => {
          if (!own.signal.aborted) setState((old) => (old.status === "ready" ? old : { status: "error" }));
        })
        .finally(() => {
          limit.done();
          if (!own.signal.aborted) schedule();
        });
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (timer !== null) clearTimeout(timer);
        timer = null;
        controller?.abort();
      } else {
        offAir = 0;
        ask();
      }
    };

    ask();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [settings.pollIntervalSeconds, settings.offAirPollMaxSeconds, round]);

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setRound((n) => n + 1);
  }, []);
  return { state, settings, settled, answered, retry };
}
