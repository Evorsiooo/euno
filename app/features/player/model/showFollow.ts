import { useEffect } from "react";
import { field } from "../../../entities/session/json";
import { currentSession } from "./runtime";

/** Used when an answer names no wait, in ms. The server's own pace (`nextPollSeconds`) is what normally applies. */
const FALLBACK_WAIT_MS = 30_000;

export type ShowFollowOptions = {
  readonly channelId: string;
  /** Reads the schedule again. */
  readonly refresh: () => void;
  readonly fetch?: typeof fetch;
};

/**
 * While a show is live, asks the server at the pace it gives whether the DJ changed the queue, and reads the schedule
 * again when they did: once at once and once on the next look, in case a stored copy answered the first time.
 * Returns the way to stop.
 */
export function followShow(options: ShowFollowOptions): () => void {
  const run: typeof fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const stopped = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seen = "";
  let again = false;

  const look = async (): Promise<void> => {
    let wait = FALLBACK_WAIT_MS;
    try {
      const response = await run(`/api/studio/sync?channelId=${encodeURIComponent(options.channelId)}`, { credentials: "omit", signal: stopped.signal });
      const body: unknown = response.status === 200 ? await response.json() : null;
      const seconds = field(body, "nextPollSeconds");
      if (typeof seconds === "number" && seconds >= 1) wait = seconds * 1_000;
      const session = field(body, "sessionId");
      const queue = field(body, "snapshot", "queueSeq");
      if (typeof session === "string" && typeof queue === "number" && queue > 0) {
        const mark = `${session}:${queue}`;
        if (mark !== seen || again) {
          again = mark !== seen;
          seen = mark;
          options.refresh();
        }
      }
    } catch {
      // Quiet: the next look tries again.
    }
    if (!stopped.signal.aborted) timer = setTimeout(() => void look(), wait);
  };
  void look();

  return () => {
    stopped.abort();
    if (timer !== undefined) clearTimeout(timer);
  };
}

/** `followShow` for the player, while `live`. */
export function useShowFollow(live: boolean, channelId: string): void {
  useEffect(() => {
    if (!live) return;
    return followShow({ channelId, refresh: () => currentSession()?.refreshTimeline() });
  }, [live, channelId]);
}
