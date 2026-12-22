import { useEffect, useSyncExternalStore } from "react";
import type { Leveller } from "./airMix";
import { field } from "../../../entities/session/json";
import { LISTENER_VOICE_FALLBACK, listenerVoiceFromAnswer, type ListenerVoiceSettings } from "../../../entities/voice/settings";

/** The admin's values the Studio uses. The seeds below match the server's and apply until it answers. */
export type StudioSettings = {
  readonly voice: ListenerVoiceSettings;
  readonly deadAirEnabled: boolean;
  readonly deadAirSeconds: number;
  readonly deadAirLevelDb: number;
  readonly micLowDb: number;
  readonly micHighDb: number;
  /** null when the admin switched it off. */
  readonly leveller: Leveller | null;
  /** How often the queue is read while live, in seconds. */
  readonly livePollSeconds: number;
  /** How many jingle pads the Live page shows. */
  readonly padCount: number;
};

const LEVELLER_SEED: Leveller = { thresholdDb: -24, kneeDb: 12, ratio: 4, attackMs: 5, releaseMs: 180 };

export const STUDIO_FALLBACK: StudioSettings = {
  voice: LISTENER_VOICE_FALLBACK,
  deadAirEnabled: true,
  deadAirSeconds: 8,
  deadAirLevelDb: -50,
  micLowDb: -35,
  micHighDb: -6,
  leveller: LEVELLER_SEED,
  livePollSeconds: 5,
  padCount: 8,
};

function levellerFrom(group: unknown): Leveller | null {
  if (field(group, "levellerEnabled") === false) return null;
  const seed = LEVELLER_SEED;
  const at = (name: string, fallback: number) => {
    const value = field(group, name);
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
  };
  return {
    thresholdDb: at("levellerThresholdDb", seed.thresholdDb),
    kneeDb: at("levellerKneeDb", seed.kneeDb),
    ratio: at("levellerRatio", seed.ratio),
    attackMs: at("levellerAttackMs", seed.attackMs),
    releaseMs: at("levellerReleaseMs", seed.releaseMs),
  };
}

export function studioSettingsFromAnswer(body: unknown): StudioSettings {
  const group = field(body, "settings", "studioDefaults");
  const numberAt = (name: "deadAirSeconds" | "deadAirLevelDb" | "micLowDb" | "micHighDb") => {
    const value = field(group, name);
    return typeof value === "number" && Number.isFinite(value) ? value : STUDIO_FALLBACK[name];
  };
  const poll = field(body, "settings", "studioProtocol", "livePollSeconds");
  const pads = field(group, "padCount");
  return {
    padCount: typeof pads === "number" && Number.isInteger(pads) && pads >= 0 && pads <= 32 ? pads : STUDIO_FALLBACK.padCount,
    livePollSeconds: typeof poll === "number" && poll >= 1 && poll <= 60 ? poll : STUDIO_FALLBACK.livePollSeconds,
    voice: listenerVoiceFromAnswer(body),
    deadAirEnabled: field(group, "deadAirEnabled") !== false,
    deadAirSeconds: numberAt("deadAirSeconds"),
    deadAirLevelDb: numberAt("deadAirLevelDb"),
    micLowDb: numberAt("micLowDb"),
    micHighDb: numberAt("micHighDb"),
    leveller: levellerFrom(group),
  };
}

let current = STUDIO_FALLBACK;
let asked = false;
const listeners = new Set<() => void>();

export const studioSettings = () => current;

/** Reads the settings once, the first time the Studio needs them. A failed read is tried again the next time. */
export function readStudioSettings(): void {
  if (asked) return;
  asked = true;
  void fetch("/api/station-settings", { credentials: "same-origin" })
    .then(async (response) => {
      if (response.status !== 200) throw new Error("unavailable");
      current = studioSettingsFromAnswer(await response.json());
      listeners.forEach((listener) => listener());
    })
    .catch(() => {
      asked = false;
    });
}

export function useStudioSettings(): StudioSettings {
  useEffect(readStudioSettings, []);
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    studioSettings,
    studioSettings,
  );
}
