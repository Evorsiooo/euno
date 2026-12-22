import { useEffect, useRef, useState } from "react";
import { useStation } from "../../../entities/station/station";
import { requestLimit } from "../../../entities/session/requestLimit";
import { nextShowFromAnswer, type NextShow } from "./embedModel";

/** Reads the public schedule once, and again when the show it names has started. A failed read shows nothing. */
export function useNextShow(): NextShow | null {
  const station = useStation();
  const timeout = useRef(station.requestTimeoutSeconds);
  timeout.current = station.requestTimeoutSeconds;
  const [next, setNext] = useState<NextShow | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const limit = requestLimit(controller.signal, timeout.current);
    let timer: ReturnType<typeof setTimeout> | undefined;
    fetch("/api/schedule", { credentials: "omit", signal: limit.signal })
      .then(async (response) => (response.status === 200 ? nextShowFromAnswer(await response.json().catch(() => null), Date.now()) : null))
      .then((found) => {
        if (controller.signal.aborted) return;
        setNext(found);
        // A minute after the start, so the cached answer has moved on. Long waits are cut: a timer cannot hold weeks.
        if (found !== null) timer = setTimeout(() => setRound((n) => n + 1), Math.min(found.startUtcMs - Date.now() + 60_000, 86_400_000));
      })
      .catch(() => undefined)
      .finally(limit.done);
    return () => {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [round]);

  return next;
}
