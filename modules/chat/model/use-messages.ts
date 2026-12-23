/**
 * Keeps the messages up to date by asking again after a pause (ADR 0001: polling). It asks only while the chat is on the
 * screen of a visible page, and less often when nothing new has come for a while, to spend few requests.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { computeReconnectDelayMs } from "../../../core";
import { NAME_BOUND, readMessages, TEXT_BOUND, type Answer, type Change, type Message } from "./api";
import { withOwn, type Own } from "./own";

export type ChatState = { readonly status: "loading" } | { readonly status: "error" } | { readonly status: "ready"; readonly messages: readonly Message[] };

/** True while the block is on screen and the page is visible. */
function useWatched(block: RefObject<HTMLElement | null>): boolean {
  const [onScreen, setOnScreen] = useState(false);
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  useEffect(() => {
    const element = block.current;
    if (element === null) return;
    const observer = new IntersectionObserver((entries) => setOnScreen(entries.some((entry) => entry.isIntersecting)));
    observer.observe(element);
    const look = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", look);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", look);
    };
  }, [block]);
  return onScreen && visible;
}

/** The wait before the next look. Failed looks in a row make it longer, with some chance added (ADR 0001). */
export function nextLookMs(pace: Answer, unchanged: number, failures: number, random: number): number {
  const seconds = unchanged >= pace.quietAfterLooks ? pace.quietPollSeconds : pace.pollSeconds;
  if (failures === 0) return seconds * 1_000;
  return computeReconnectDelayMs(failures, random, { baseDelayMs: seconds * 1_000, maxDelayMs: pace.retryMaxSeconds * 1_000, jitterRatio: pace.retrySpreadPercent / 100 });
}

export interface Lengths {
  readonly name: number;
  readonly text: number;
}

export function useMessages(block: RefObject<HTMLElement | null>): { readonly state: ChatState; readonly lengths: Lengths; readonly retry: () => void; readonly changed: (change: Change) => void } {
  const watched = useWatched(block);
  const [state, setState] = useState<ChatState>({ status: "loading" });
  const [round, setRound] = useState(0);
  const [lengths, setLengths] = useState<Lengths>({ name: NAME_BOUND, text: TEXT_BOUND });
  const [own, setOwn] = useState<Own>({ added: [], removed: [] });
  /** How long a shared answer may lag behind, from the last one read. */
  const lagMs = useRef(0);
  const read = useRef(false);
  /** The pace from the last answer, kept when the looking starts over, so a failure then still backs off. */
  const pace = useRef<Answer | null>(null);

  useEffect(() => {
    // The first read happens even before the block has been scrolled to, so it is never found empty.
    if (!watched && read.current) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let newest = -1;
    let unchanged = 0;
    let failures = 0;
    const look = async (): Promise<void> => {
      const answer = await readMessages(controller.signal);
      if (controller.signal.aborted) return;
      read.current = true;
      if (answer === null) {
        failures += 1;
        // What is already shown stays; only a chat that never loaded says so.
        setState((now) => (now.status === "ready" ? now : { status: "error" }));
      } else {
        failures = 0;
        pace.current = answer;
        lagMs.current = (answer.cacheSeconds + 1) * 1_000;
        const last = answer.messages.at(-1)?.id ?? 0;
        unchanged = last === newest ? unchanged + 1 : 0;
        newest = last;
        setState({ status: "ready", messages: answer.messages });
        setLengths((now) => (now.name === answer.nameMaxLength && now.text === answer.messageMaxLength ? now : { name: answer.nameMaxLength, text: answer.messageMaxLength }));
      }
      if (pace.current === null || !watched) return;
      timer = setTimeout(() => void look().catch(() => undefined), nextLookMs(pace.current, unchanged, failures, Math.random()));
    };
    void look().catch(() => undefined);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [watched, round]);

  const retry = useCallback(() => setRound((n) => n + 1), []);
  const changed = useCallback(({ added, removed }: Change) => {
    const until = Date.now() + lagMs.current;
    setOwn((now) => ({ added: [...now.added.filter((entry) => entry.until > Date.now()), ...(added === null ? [] : [{ message: added, until }])], removed: [...now.removed, ...removed] }));
    // Someone is talking again, so replies are looked for at the usual pace.
    setRound((n) => n + 1);
  }, []);
  const shown: ChatState = state.status === "ready" ? { status: "ready", messages: withOwn(state.messages, own, Date.now()) } : state;
  return { state: shown, lengths, retry, changed };
}
