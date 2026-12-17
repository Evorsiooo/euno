import type { Cues } from "./libraryApi";

/** The four cue points in the order they play. */
export const CUE_FIELDS = [
  { key: "startMs", label: "Start", hint: "Where playback starts, in seconds." },
  { key: "introMs", label: "Intro ends", hint: "Where the intro ends, in seconds." },
  { key: "outroMs", label: "Outro starts", hint: "Where the outro starts, in seconds." },
  { key: "endMs", label: "End", hint: "Where the track ends, in seconds." },
] as const;

export type CueKey = (typeof CUE_FIELDS)[number]["key"];

/** Milliseconds as the text shown in a cue box: seconds, up to three decimals, empty when not set. */
export function cueText(ms: number | null): string {
  if (ms === null) return "";
  return String(ms / 1000);
}

/** The text of a cue box as milliseconds. Null when empty, undefined when it is not a number of seconds. */
export function cueFromText(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (!/^\d{1,7}([.,]\d{1,3})?$/.test(trimmed)) return undefined;
  return Math.round(Number(trimmed.replace(",", ".")) * 1000);
}

/** Why a set of cue texts cannot be saved, or null. Same rule as the server (the set points must not go backwards and must fit in the track), which stays the final check. */
export function cueProblem(texts: Readonly<Record<CueKey, string>>, durationMs: number): string | null {
  const values: number[] = [];
  for (const { key } of CUE_FIELDS) {
    const value = cueFromText(texts[key]);
    if (value === undefined) return "Cue points are numbers of seconds, for example 12.5.";
    if (value !== null) values.push(value);
  }
  for (let i = 1; i < values.length; i++) {
    if ((values[i] ?? 0) < (values[i - 1] ?? 0)) return "Cue points must not go backwards.";
  }
  if (values.some((value) => value > durationMs)) return "A cue point is after the end of the track.";
  return null;
}

export function cuesFromTexts(texts: Readonly<Record<CueKey, string>>): Cues {
  const get = (key: CueKey) => cueFromText(texts[key]) ?? null;
  return { startMs: get("startMs"), introMs: get("introMs"), outroMs: get("outroMs"), endMs: get("endMs") };
}

/** Track length as m:ss, or h:mm:ss for an hour or more. */
export function lengthText(durationMs: number): string {
  const total = Math.max(0, Math.round(durationMs / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
