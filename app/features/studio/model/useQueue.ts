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
  /** A change is on its way. Track ids move with every change, so nothing else may be asked until the queue is read again. */
  readonly busy: boolean;
  /** The last change was not applied. */
  readonly refused: boolean;
  /** Sends one queue command and reads the queue again, so the change shows at once. */
  readonly change: (command: CommandBody) => Promise<boolean>;
};

/** The live DJ's queue, read again every few seconds while the screen is open. */
export function useQueue(): QueueState {
  const { livePollSeconds } = useStudioSettings();
  const [queue, setQueue] = useState<Queue | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(false);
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
      setBusy(true);
      try {
        const applied = await studioShow.run(command);
        setRefused(!applied);
        await read();
        return applied;
      } finally {
        setBusy(false);
      }
    },
    [read],
  );

  return { queue, failed, busy, refused, retry: () => void read(), change };
}
