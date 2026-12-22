import { timedFetch } from "../../../entities/station/stationFetch";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PadSound } from "./airMix";
import { padsFor, readJingles, readPadChoice, writePadChoice, type Jingle, type PadChoice } from "./pads";
import { airMix, studioShow, studioVoice } from "./show";
import { useStudioSettings } from "./studioSettings";

export type PlayingPad = { readonly pad: number; readonly startedMs: number; readonly durationMs: number };

/** The DJ's pads while live: the jingles, the choice, and playing them. */
export function usePads() {
  const { padCount } = useStudioSettings();
  const [jingles, setJingles] = useState<readonly Jingle[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [choice, setChoice] = useState<PadChoice>(() => readPadChoice());
  const [playing, setPlaying] = useState<readonly PlayingPad[]>([]);
  const [refused, setRefused] = useState(false);
  const sounds = useRef(new Map<number, PadSound>());
  const files = useRef(new Map<string, Promise<ArrayBuffer | null>>());

  const load = useCallback(async (): Promise<void> => {
    setFailed(false);
    const next = await readJingles("default", AbortSignal.timeout(10_000)).catch(() => null);
    if (next === null) setFailed(true);
    else setJingles(next);
  }, []);
  useEffect(() => void load(), [load]);

  /** A jingle's file, fetched once. A failed fetch is tried again at the next press. */
  const file = useCallback((jingle: Jingle): Promise<ArrayBuffer | null> => {
    const held = files.current.get(jingle.url);
    if (held !== undefined) return held;
    const next = timedFetch(jingle.url, { credentials: "omit" })
      .then((response) => (response.ok ? response.arrayBuffer() : null))
      .catch(() => null)
      .then((data) => {
        if (data === null) files.current.delete(jingle.url);
        return data;
      });
    files.current.set(jingle.url, next);
    return next;
  }, []);

  const pads = jingles === null ? null : padsFor(padCount, jingles, choice);
  // Fetched ahead, so a press plays at once.
  const ready = pads?.map((jingle) => jingle?.url ?? "").join(" ");
  useEffect(() => {
    pads?.forEach((jingle) => jingle !== null && void file(jingle));
  }, [ready, file]);

  /** A pad pressed while it plays starts again. */
  const press = async (pad: number, jingle: Jingle): Promise<void> => {
    // Before the file is fetched, while this still counts as a press.
    void airMix.prime();
    const data = await file(jingle);
    sounds.current.get(pad)?.stop();
    const sound = data === null ? null : await airMix.play(data);
    setRefused(sound === null);
    if (sound === null) return;
    sounds.current.set(pad, sound);
    const entry = { pad, startedMs: Date.now(), durationMs: sound.durationMs };
    setPlaying((now) => [...now.filter((other) => other.pad !== pad), entry]);
    // Says whether the voice carries it, so listeners connected to the voice do not play it a second time.
    const voice = studioVoice.state();
    const onVoice = airMix.mixed() && voice.status === "live" && !voice.listenersPaused;
    void studioShow.run({ type: "soundboard.trigger", payload: { padId: `pad-${pad + 1}`, clipTrackId: jingle.id, onVoice } });
    await sound.ended;
    setPlaying((now) => now.filter((other) => other !== entry));
  };

  const assign = (pad: number, id: string): void => {
    // Fixes what every pad shows now, so changing one does not move the others.
    const next = Array.from({ length: padCount }, (_, at) => (at === pad ? id : (choice[at] ?? pads?.[at]?.id ?? null)));
    setChoice(next);
    writePadChoice(next);
  };

  return { pads, jingles: jingles ?? [], failed, refused, playing, retry: () => void load(), press, assign };
}
