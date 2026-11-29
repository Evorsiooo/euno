import { createEunoClient, type HealthStatusPayload } from "@euno/client";
import { useCallback, useEffect, useRef, useState } from "react";

export type StationStatusSnapshot = HealthStatusPayload;

export type AsyncViewState<T> =
  | { readonly status: "loading" }
  | { readonly status: "empty"; readonly reason: string }
  | { readonly status: "populated"; readonly data: T }
  | { readonly status: "error"; readonly message: string };

/**
 * Headless station status controller managing abort-safe status polling and
 * the four mandatory async states (loading, empty, populated, error).
 */
export function useStationStatus(channelId: string) {
  const [state, setState] = useState<AsyncViewState<HealthStatusPayload>>({
    status: "loading",
  });
  const [refreshTick, setRefreshTick] = useState(0);
  const requestSeqRef = useRef(0);

  const refresh = useCallback(() => {
    setState({ status: "loading" });
    setRefreshTick((tick) => tick + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;

    const client = createEunoClient({
      baseUrl: "",
      channelId,
      timeoutMs: 4_000,
    });

    void client
      .getHealth(controller.signal)
      .then((payload) => {
        if (seq !== requestSeqRef.current) {
          return;
        }
        setState({ status: "populated", data: payload });
      })
      .catch(() => {
        if (seq !== requestSeqRef.current || controller.signal.aborted) {
          return;
        }
        setState({
          status: "error",
          message: "Unable to reach the station control plane right now.",
        });
      });

    return () => {
      controller.abort();
    };
  }, [channelId, refreshTick]);

  return { state, refresh };
}
