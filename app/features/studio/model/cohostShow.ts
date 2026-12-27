/** This tab's co-hosting, and what the Studio screens read about co-hosts. */
import { useEffect, useState, useSyncExternalStore } from "react";
import { send } from "../../../entities/http/send";
import { signingOut } from "../../../entities/session/hint";
import { field } from "../../../entities/session/json";
import { currentStation } from "../../../entities/station/station";
import { requestLimit } from "../../../entities/session/requestLimit";
import { createCohost, type Cohost } from "./cohost";
import { cohostApi } from "./cohostApi";
import { openMic } from "./mic";
import { readMicChoice } from "./micChoice";
import { loadPublisher } from "../../../entities/voice/publish";
import { airMix } from "./show";
import { readStudioSettings, studioSettings } from "./studioSettings";
import { createDjVoice, type DjVoice } from "./voice";
import { screenTimings } from "../../../entities/station/timings";

const CHANNEL_ID = "default";
const api = cohostApi(CHANNEL_ID, (why) => cohost.ended(why));
export const cohostVoice = createDjVoice({ api, loadPublisher, settings: () => studioSettings().voice });

export const cohost = createCohost({
  voice: cohostVoice,
  open: async () => {
    const settings = readStudioSettings();
    const track = await openMic();
    await settings;
    await airMix.prime();
    return track;
  },
  mix: {
    prime: () => void airMix.prime(),
    on: (mic) => airMix.open(mic, readMicChoice().music ? null : studioSettings().leveller),
    setMuted: (muted) => airMix.setMuted(muted),
    off: () => airMix.close(),
  },
  leave: () => api.leave(studioSettings().voice.retryMaxMs),
});

signingOut.subscribe(() => cohost.leave());

export function useCohost(): Cohost {
  return useSyncExternalStore(cohost.subscribe, cohost.state, cohost.state);
}

export function useCohostVoice(): DjVoice {
  return useSyncExternalStore(cohostVoice.subscribe, cohostVoice.state, cohostVoice.state);
}

async function post(path: string, body: unknown): Promise<unknown> {
  const limit = requestLimit(undefined, currentStation().requestTimeoutSeconds);
  try {
    const reply = await send("POST", path, body, limit.signal);
    return reply?.status === 200 ? reply.body : null;
  } catch {
    return null;
  } finally {
    limit.done();
  }
}

/** Whether somebody's show is on, for offering to join it. */
export function useShowIsLive(): boolean {
  const [live, setLive] = useState(false);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      const limit = requestLimit(undefined, currentStation().requestTimeoutSeconds);
      let wait = screenTimings().cohostLookSeconds;
      try {
        const reply = await send("GET", `/api/studio/sync?channelId=${CHANNEL_ID}`, undefined, limit.signal);
        if (!stopped && reply?.status === 200) setLive(field(reply.body, "live") === true);
        const next = field(reply?.body, "nextPollSeconds");
        if (typeof next === "number" && next >= 1) wait = next;
      } catch {
        // Asked again later.
      }
      limit.done();
      if (!stopped) timer = setTimeout(() => void look(), wait * 1_000);
    };
    void look();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
  return live;
}

/**
 * While a show is on, whether it is this account's own (the person is live in another tab or on another device). Only the
 * host is given the list of co-hosts, so asking for it tells. "unknown" until the answer arrives.
 */
export function useLiveShowOwner(live: boolean): "mine" | "other" | "unknown" {
  const [owner, setOwner] = useState<"mine" | "other" | "unknown">("unknown");
  useEffect(() => {
    if (!live) return;
    let stopped = false;
    void post("/api/studio/cohosts/list", { channelId: CHANNEL_ID }).then((body) => {
      if (!stopped) setOwner(body === null ? "other" : "mine");
    });
    return () => {
      stopped = true;
      setOwner("unknown");
    };
  }, [live]);
  return owner;
}

export type ListedCohost = { readonly userId: string; readonly name: string };

/** The co-hosts of this DJ's show, asked for as often as the voice is checked, and the way to take one out. */
export function useCohostList(): { readonly list: readonly ListedCohost[]; readonly refused: boolean; readonly remove: (userId: string) => void } {
  const [list, setList] = useState<readonly ListedCohost[]>([]);
  const [refused, setRefused] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let stopped = false;
    const read = async () => {
      const body = await post("/api/studio/cohosts/list", { channelId: CHANNEL_ID });
      const rows = field(body, "cohosts");
      if (stopped || !Array.isArray(rows)) return;
      setList(
        rows.flatMap((row: unknown) => {
          const userId = field(row, "userId");
          const name = field(row, "username");
          return typeof userId === "string" ? [{ userId, name: typeof name === "string" ? name : "Co-host" }] : [];
        }),
      );
    };
    void read();
    const timer = setInterval(() => void read(), studioSettings().voice.recheckMs);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [round]);
  const remove = (userId: string) => {
    void post("/api/studio/cohosts/remove", { channelId: CHANNEL_ID, userId }).then((body) => {
      setRefused(body === null);
      setRound((n) => n + 1);
    });
  };
  return { list, refused, remove };
}

/** Asks a DJ who is not on this show to join it. `unknown`: no DJ has that username. */
export async function inviteCohost(username: string): Promise<"invited" | "unknown" | "failed"> {
  const reply = await send("POST", "/api/studio/cohosts/invite", { channelId: CHANNEL_ID, username }, new AbortController().signal).catch(() => null);
  return reply?.status === 200 ? "invited" : reply?.status === 404 ? "unknown" : "failed";
}
