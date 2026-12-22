import { useEffect, useSyncExternalStore } from "react";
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
};

export const STUDIO_FALLBACK: StudioSettings = {
  voice: LISTENER_VOICE_FALLBACK,
  deadAirEnabled: true,
  deadAirSeconds: 8,
  deadAirLevelDb: -50,
  micLowDb: -35,
  micHighDb: -6,
};

export function studioSettingsFromAnswer(body: unknown): StudioSettings {
  const group = field(body, "settings", "studioDefaults");
  const numberAt = (name: "deadAirSeconds" | "deadAirLevelDb" | "micLowDb" | "micHighDb") => {
    const value = field(group, name);
    return typeof value === "number" && Number.isFinite(value) ? value : STUDIO_FALLBACK[name];
  };
  return {
    voice: listenerVoiceFromAnswer(body),
    deadAirEnabled: field(group, "deadAirEnabled") !== false,
    deadAirSeconds: numberAt("deadAirSeconds"),
    deadAirLevelDb: numberAt("deadAirLevelDb"),
    micLowDb: numberAt("micLowDb"),
    micHighDb: numberAt("micHighDb"),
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
