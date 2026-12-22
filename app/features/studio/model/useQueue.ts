import { useCallback, useEffect, useRef, useState } from "react";
import type { CommandBody } from "./api";
import type { Queue } from "./queueApi";
import { studioQueue, studioShow } from "./show";
import { useStudioSettings } from "./studioSettings";

export type QueueState = {
  /** null until the first answer. */
  readonly queue: Queue | null;
  readonly failed: boolean;
  readonly retry: () => void;
  /** Sends one queue command and reads the queue again, so the change shows at once. */
  readonly change: (command: CommandBody) => Promise<boolean>;
};

/** The live DJ's queue, read again every few seconds while the screen is open. */
export function useQueue(): QueueState {
  const { livePollSeconds } = useStudioSettings();
  const [queue, setQueue] = useState<Queue | null>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);
  const closed = useRef(new AbortController());

  const read = useCallback(async (): Promise<void> => {
    const mine = (latest.current += 1);
    const signal = AbortSignal.any([closed.current.signal, AbortSignal.timeout(10_000)]);
    const next = await studioQueue.queue(signal).catch(() => null);
    // A newer read (after a change) wins over an older one that answers late.
    if (mine !== latest.current || closed.current.signal.aborted) return;
    setFailed(next === null);
    if (next !== null) setQueue(next);
  }, []);

  useEffect(() => {
    closed.current = new AbortController();
    void read();
    const timer = setInterval(() => void read(), livePollSeconds * 1_000);
    return () => {
      clearInterval(timer);
      closed.current.abort();
    };
  }, [read, livePollSeconds]);

  const change = useCallback(
    async (command: CommandBody) => {
      const applied = await studioShow.run(command);
      await read();
      return applied;
    },
    [read],
  );

  return { queue, failed, retry: () => void read(), change };
}
