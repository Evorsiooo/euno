import { useEffect, useState, useSyncExternalStore } from "react";
import { roomVoices } from "../../../entities/voice/roomVoices";
import { clockText } from "../../../shared/ui/time";
import { createDeskMix } from "../../../entities/desk/deskMix";
import { followOutput } from "../../../entities/output/output";
import { createAirMix } from "./airMix";
import { createDesk, deskFromAnswer, type DeskKept, type DeskStore, type DeskView } from "./desk";
import { readMicChoice } from "./micChoice";
import { studioApi } from "./api";
import { createDeadAirWatch } from "./deadAir";
import { drawEvery, readLevel } from "./level";
import { readStudioSettings, studioSettings } from "./studioSettings";
import { createMicControl, openMic, type MicState } from "./mic";
import { loadPublisher } from "../../../entities/voice/publish";
import { queueApi } from "./queueApi";
import { createDjVoice, type DjVoice } from "./voice";
import { createRecordFeed } from "./recordFeed";
import { createVoiceRecording } from "./voiceRecording";
import { voiceApi } from "./voiceApi";
import { createStudioSession, type Remembered, type StudioState } from "./session";

/** One station, one channel: the same id the public player listens on. */
export const CHANNEL_ID = "default";
const KEY = "euno:live-since";

/** Per tab, so a reload carries on the show. Storage can be blocked; then a reload simply does not. */
const remembered: Remembered = {
  read() {
    try {
      const [sinceMs, leaseMs] = (window.sessionStorage.getItem(KEY) ?? "").split(":").map(Number);
      return sinceMs !== undefined && leaseMs !== undefined && sinceMs > 0 && leaseMs > 0 ? { sinceMs, leaseMs } : null;
    } catch {
      return null;
    }
  },
  write(memory) {
    try {
      if (memory === null) window.sessionStorage.removeItem(KEY);
      else window.sessionStorage.setItem(KEY, `${memory.sinceMs}:${memory.leaseMs}`);
    } catch {
      // Storage blocked: nothing to remember.
    }
  },
};

/** The tab's one live show. It lives here, outside every screen, so moving between pages does not end it. */
const api = studioApi(CHANNEL_ID);
export const studioShow = createStudioSession({ api, remembered });

export const studioQueue = queueApi(CHANNEL_ID);
export const studioVoice = createDjVoice({ api: voiceApi(CHANNEL_ID), loadPublisher, settings: () => studioSettings().voice });
/** The voice as it goes out, kept for the replay. */
const recording = createVoiceRecording({ channelId: CHANNEL_ID });
/** The microphone and the jingle pads, mixed into what the voice sends. */
export const airMix = createAirMix();
roomVoices.watch((track) => airMix.hear(track));
const recordFeed = createRecordFeed(airMix, () => studioVoice.state().status === "live" && !studioVoice.state().listenersPaused);
studioVoice.subscribe(recordFeed.apply);
const onAirVoice = {
  start: (mic: MediaStreamTrack) => {
    const onAir = airMix.open(mic, readMicChoice().music ? null : studioSettings().leveller);
    void recording.start(recordFeed.open(mic));
    return studioVoice.start(onAir);
  },
  stop: () => {
    // Before the mix closes, so the last file is whole.
    recording.stop();
    recordFeed.close();
    studioVoice.stop();
    airMix.close();
  },
  setMuted: (muted: boolean) => {
    recordFeed.setMuted(muted);
    if (!airMix.setMuted(muted)) studioVoice.setMuted(muted);
  },
};
let deskHoldMs = 0;
let others = 0;
const otherVoices = new Set<() => void>();
roomVoices.watch(() => {
  others += 1;
  holdForRoom();
  for (const listener of [...otherVoices]) listener();
  return () => {
    others -= 1;
    holdForRoom();
    for (const listener of [...otherVoices]) listener();
  };
});

/** Whether anyone else's voice is in the show. */
export function useOthersInRoom(): boolean {
  return useSyncExternalStore(
    (listener) => (otherVoices.add(listener), () => void otherVoices.delete(listener)),
    () => others > 0,
    () => false,
  );
}

/** The DJ desk. Its audio starts at the DJ's first press on it. */
let deskContext: AudioContext | null = null;
let deskMix: ReturnType<typeof createDeskMix> | null = null;
const DESK_KEPT = "euno.desk";
/** This tab only, and only until the show ends. A browser that keeps nothing just loses the marks on reload. */
const deskStore: DeskStore = {
  read: () => {
    try {
      return JSON.parse(window.sessionStorage.getItem(DESK_KEPT) ?? "null") as DeskKept | null;
    } catch {
      return null;
    }
  },
  write: (kept) => {
    try {
      if (kept === null) window.sessionStorage.removeItem(DESK_KEPT);
      else window.sessionStorage.setItem(DESK_KEPT, JSON.stringify(kept));
    } catch {
      // Storage is off or full.
    }
  },
};
export const studioDesk = createDesk({
  store: deskStore,
  sendEveryMs: () => studioSettings().deskSendEveryMs,
  send: (command) => studioShow.run(command),
  mix: () => {
    if (typeof AudioContext === "undefined") return null;
    if (deskContext === null) {
      deskContext = new AudioContext();
      // What the DJ hears of the decks follows the chosen output, like everything else they hear.
      followOutput(deskContext);
    }
    void deskContext.resume().catch(() => undefined);
    return (deskMix ??= createDeskMix({ context: deskContext, driftMs: () => studioSettings().deskDriftMs }));
  },
  delayMs: () => studioSettings().deskDelaySeconds * 1_000,
  holdVoice: (ms) => {
    deskHoldMs = ms;
    holdForRoom();
  },
});
/** With someone else in the room nothing is held back: a conversation a few seconds late does not work. */
function holdForRoom(): void {
  airMix.delay(others === 0 ? deskHoldMs / 1_000 : 0);
}

const DESK_KEY = "euno:desk";

/** Whether this tab had the desk open; `null` when it does not say. */
function deskWasOpen(): boolean | null {
  try {
    const kept = window.sessionStorage.getItem(DESK_KEY);
    return kept === null ? null : kept === "1";
  } catch {
    return null;
  }
}

function keepDesk(open: boolean): void {
  try {
    window.sessionStorage.setItem(DESK_KEY, open ? "1" : "0");
  } catch {
    // Storage blocked: nothing to remember.
  }
}

/** After a reload, or a move from another tab: the decks as the show left them. */
async function restoreDesk(): Promise<void> {
  await readStudioSettings();
  const desk = deskFromAnswer(await api.sync().catch(() => null));
  if (desk === null || studioDesk.view().on) return;
  // A DJ who went back to Simple stays there; in a new tab, only a deck still playing brings the desk up.
  const { A, B } = desk.snapshot.decks;
  // A deck still playing always brings the desk up: without it the DJ could not stop it.
  if (A.playing || B.playing || deskWasOpen() === true) studioDesk.restore(desk.snapshot, desk.tracks);
}

let shownOpen = false;
studioDesk.subscribe(() => {
  // Not while a show is ending or gone: the next one starts from Simple by itself.
  const { on } = studioDesk.view();
  if (on !== shownOpen && studioShow.state().phase === "live") keepDesk((shownOpen = on));
});

let wasLive = false;
studioShow.subscribe(() => {
  const live = studioShow.state().phase === "live";
  if (live && !wasLive) void restoreDesk().catch(() => undefined);
  if (!live && wasLive) {
    shownOpen = false;
    keepDesk(false);
    studioDesk.reset();
  }
  wasLive = live;
});

/** Ends the show. With the desk open, listeners first get the last of it: they run behind. */
export async function endShow(): Promise<void> {
  if (!studioDesk.view().on) return studioShow.end();
  if (await studioDesk.windDown()) await studioShow.end();
}

export function useStudioDesk(): DeskView {
  return useSyncExternalStore(studioDesk.subscribe, studioDesk.view, studioDesk.view);
}

// Audio starts only from a press, and going live is one.
// Asked again once the microphone is open: after a reload there was no press, and capturing lets the browser start it.
const openOnPress: typeof openMic = async () => {
  void airMix.prime();
  // The admin's values are needed before the voice starts: the first show may be the first thing this tab does.
  const settings = readStudioSettings();
  const track = await openMic();
  await settings;
  await airMix.prime();
  return track;
};
export const studioMic = createMicControl(studioShow, onAirVoice, openOnPress, createDeadAirWatch({ rules: studioSettings, read: readLevel }));
studioShow.subscribe(() => {
  if (studioShow.state().phase === "live") void readStudioSettings();
});

export function useStudioMic(): MicState {
  return useSyncExternalStore(studioMic.subscribe, studioMic.state, studioMic.state);
}

export function useDjVoice(): DjVoice {
  return useSyncExternalStore(studioVoice.subscribe, studioVoice.state, studioVoice.state);
}

/** The show's state. Mounting it picks up a show this tab had before a reload; a tab that was not live asks nothing. */
export function useStudioShow(): StudioState {
  useEffect(() => {
    void studioShow.resume().catch(() => undefined);
  }, []);
  return useSyncExternalStore(studioShow.subscribe, studioShow.state, studioShow.state);
}

/** The clock, read once a second while `running`. */
export function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(id);
  }, [running]);
  return now;
}

/** The microphone's loudness from 0 to 100 while it is open and `running`. */
export function useMicLevel(running: boolean): number {
  const [level, setLevel] = useState(0);
  const track = running ? studioMic.track() : null;
  useEffect(() => {
    if (track === null) return;
    const reader = readLevel(track);
    const every = drawEvery(150);
    let taken = 0;
    let loudest = -60;
    const timer = setInterval(() => {
      // Every reading counts, so a pause between words does not draw as silence when the bars hold still.
      loudest = Math.max(loudest, reader.read()?.rmsDb ?? -60);
      if ((taken += 1) % every !== 0) return;
      // The top 60 dB under full scale, as on Audio check.
      const db = loudest;
      loudest = -60;
      setLevel(Math.min(100, Math.max(0, Math.round(((db + 60) / 60) * 100))));
    }, 150);
    return () => {
      clearInterval(timer);
      reader.close();
      setLevel(0);
    };
  }, [track]);
  return level;
}

export { clockText };
