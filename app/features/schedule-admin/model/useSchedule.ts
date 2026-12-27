import { useCallback, useEffect, useRef, useState } from "react";
import { send } from "../../../entities/http/send";
import { failureOf, playlistsFromAnswer, scheduleFromAnswer, type Choice, type Failure, type Person, type Show } from "./scheduleApi";

export type ScheduleState =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly timeZone: string; readonly shows: readonly Show[]; readonly people: readonly Person[]; readonly playlists: readonly Choice[]; readonly stale?: boolean };

async function read(path: string, signal: AbortSignal): Promise<unknown> {
  const reply = await send("GET", path, undefined, signal);
  if (reply === null || reply.status !== 200) throw new Error("read failed");
  return reply.body;
}

async function readAll(signal: AbortSignal): Promise<ScheduleState> {
  const [scheduleBody, playlistBody] = await Promise.all([read("/api/admin/schedule", signal), read("/api/admin/playlists", signal)]);
  const schedule = scheduleFromAnswer(scheduleBody);
  const playlists = playlistsFromAnswer(playlistBody);
  if (schedule === null || playlists === null) return { status: "error" };
  return { status: "ready", ...schedule, playlists };
}

/** The shows and the choices the form offers. `reload` reads again and keeps what is on screen until the new answer arrives. */
export function useSchedule(): { readonly state: ScheduleState; readonly reload: () => void } {
  const [state, setState] = useState<ScheduleState>({ status: "loading" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const settle = (next: ScheduleState) => {
      if (!controller.signal.aborted) // A failed second read keeps what is on screen, and the screen says it may be out of date.
      setState((now) => (next.status === "error" && now.status === "ready" ? { ...now, stale: true } : next));
    };
    readAll(controller.signal).then(settle, () => settle({ status: "error" }));
    return () => controller.abort();
  }, [round]);
  return { state, reload: useCallback(() => setRound((n) => n + 1), []) };
}

/** One change at a time: a second press while one runs does nothing, and leaving the screen cancels it. */
export function useChange(): { readonly pending: boolean; readonly run: (path: string, body: unknown) => Promise<{ readonly failure: Failure | null; readonly body: unknown } | null> } {
  const [pending, setPending] = useState(false);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const run = useCallback(async (path: string, body: unknown) => {
    if (running.current !== null) return null;
    const controller = new AbortController();
    running.current = controller;
    setPending(true);
    try {
      const reply = await send("POST", path, body, controller.signal);
      return { failure: failureOf(reply), body: reply?.body };
    } catch {
      return null;
    } finally {
      if (running.current === controller) running.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }, []);
  return { pending, run };
}
