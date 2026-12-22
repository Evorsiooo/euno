import { useCallback, useEffect, useState } from "react";
import { drawEvery, readLevel } from "./level";
import { openInput, readMicChoice, saveMicChoice, type MicChoice } from "./micChoice";

export type Input = { readonly id: string; readonly name: string };

export type Check =
  /** `busy`: there is a microphone and permission, but it would not open (another program may hold it). */
  | { readonly status: "looking" | "none" | "refused" | "busy" }
  | { readonly status: "ready"; readonly inputs: readonly Input[]; readonly inputId: string; readonly rmsDb: number | null; readonly peakDb: number | null };

/** How often the microphone is read (each reading is drawn, unless less motion is asked for), and how many readings the loudest moment is remembered for (about two seconds). */
const DRAW_MS = 100;
const HELD = 20;

async function inputsOf(): Promise<Input[]> {
  const found = await navigator.mediaDevices.enumerateDevices();
  return found.filter((d) => d.kind === "audioinput").map((d, i) => ({ id: d.deviceId, name: d.label || `Microphone ${i + 1}` }));
}

function statusOf(error: unknown): "none" | "busy" | "refused" {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotFoundError") return "none";
  return name === "NotReadableError" ? "busy" : "refused";
}

/** Opens the chosen microphone on this page only and measures it. Nothing is sent anywhere. */
export function useAudioCheck() {
  const [choice, setChoice] = useState<MicChoice>(readMicChoice);
  const [check, setCheck] = useState<Check>({ status: "looking" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let over = false;
    let stop = () => {};
    const open = async () => {
      const stream = await openInput(choice);
      const track = stream.getAudioTracks()[0];
      if (track === undefined) return setCheck({ status: "none" });
      if (over) return track.stop();
      const inputs = await inputsOf().catch(() => []);
      const inputId = track.getSettings().deviceId ?? choice.deviceId ?? "";
      const reader = readLevel(track);
      const peaks: number[] = [];
      setCheck({ status: "ready", inputs, inputId, rmsDb: null, peakDb: null });
      const every = drawEvery(DRAW_MS);
      let taken = 0;
      let loudest = -Infinity;
      const timer = setInterval(() => {
        const level = reader.read();
        if (level === null) return;
        peaks.push(level.peakDb);
        if (peaks.length > HELD) peaks.shift();
        // Every reading counts, towards the words and towards the bar; only the drawing waits.
        loudest = Math.max(loudest, level.rmsDb);
        if ((taken += 1) % every !== 0) return;
        setCheck({ status: "ready", inputs, inputId, rmsDb: loudest, peakDb: Math.max(...peaks) });
        loudest = -Infinity;
      }, DRAW_MS);
      stop = () => {
        clearInterval(timer);
        reader.close();
        track.stop();
      };
      if (over) stop();
    };
    open().catch((error: unknown) => {
      if (!over) setCheck({ status: statusOf(error) });
    });
    return () => {
      over = true;
      stop();
    };
  }, [choice, attempt]);

  const choose = useCallback((next: Partial<MicChoice>) => {
    setChoice((old) => {
      const merged = { ...old, ...next };
      saveMicChoice(merged);
      return merged;
    });
  }, []);
  const retry = useCallback(() => {
    setCheck({ status: "looking" });
    setAttempt((n) => n + 1);
  }, []);
  return { check, choice, choose, retry };
}
