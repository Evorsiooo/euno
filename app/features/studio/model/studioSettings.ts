import { useEffect, useSyncExternalStore } from "react";
import { deskDelaySeconds } from "../../../../core/studio/deskDelay";
import type { Leveller } from "./airMix";
import { field } from "../../../entities/session/json";
import { LISTENER_VOICE_FALLBACK, listenerVoiceFromAnswer, type ListenerVoiceSettings } from "../../../entities/voice/settings";
import { timedFetch } from "../../../entities/session/timedFetch";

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
  /** How far behind the DJ desk listeners run, in seconds. */
  readonly deskDelaySeconds: number;
  readonly deskDriftMs: number;
  readonly deskSendEveryMs: number;
  /** How tracks are evened out, so the DJ hears the desk as listeners do. */
  readonly loudness: { readonly targetLufs?: number; readonly maxBoostDb?: number; readonly maxCutDb?: number };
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
  deskDelaySeconds: 8,
  deskDriftMs: 400,
  deskSendEveryMs: 500,
  loudness: {},
  padCount: 8,
};

function levellerFrom(body: unknown): Leveller | null {
  const group = field(body, "settings", "voiceBed");
  if (field(group, "levellerEnabled") === false) return null;
  const at = (name: string, fallback: number) => {
    const value = field(group, name);
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
  };
  const seed = LEVELLER_SEED;
  return {
    thresholdDb: at("thresholdDb", seed.thresholdDb),
    kneeDb: at("kneeDb", seed.kneeDb),
    ratio: at("ratio", seed.ratio),
    attackMs: at("attackSec", seed.attackMs / 1_000) * 1_000,
    releaseMs: at("releaseSec", seed.releaseMs / 1_000) * 1_000,
  };
}

function loudnessFrom(body: unknown): StudioSettings["loudness"] {
  const group = field(body, "settings", "loudness");
  const found = (["targetLufs", "maxBoostDb", "maxCutDb"] as const).flatMap((name) => {
    const value = field(group, name);
    return typeof value === "number" && Number.isFinite(value) ? [[name, value] as const] : [];
  });
  return Object.fromEntries(found);
}

export function studioSettingsFromAnswer(body: unknown): StudioSettings {
  const group = field(body, "settings", "studioDefaults");
  const numberAt = (name: "deadAirSeconds" | "deadAirLevelDb" | "micLowDb" | "micHighDb") => {
    const value = field(group, name);
    return typeof value === "number" && Number.isFinite(value) ? value : STUDIO_FALLBACK[name];
  };
  const poll = field(body, "settings", "studioProtocol", "livePollSeconds");
  const pads = field(group, "padCount");
  const protocol = (name: string, fallback: number) => {
    const value = field(body, "settings", "studioProtocol", name);
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
  };
  return {
    padCount: typeof pads === "number" && Number.isInteger(pads) && pads >= 0 && pads <= 32 ? pads : STUDIO_FALLBACK.padCount,
    livePollSeconds: typeof poll === "number" && poll >= 1 && poll <= 60 ? poll : STUDIO_FALLBACK.livePollSeconds,
    voice: listenerVoiceFromAnswer(body),
    deskDelaySeconds: deskDelaySeconds({ deskDelaySeconds: protocol("deskDelaySeconds", 8), livePollSeconds: protocol("livePollSeconds", 5), syncCacheSeconds: protocol("syncCacheSeconds", 2) }),
    deskDriftMs: protocol("deskDriftMs", STUDIO_FALLBACK.deskDriftMs),
    deskSendEveryMs: protocol("deskSendEveryMs", STUDIO_FALLBACK.deskSendEveryMs),
    loudness: loudnessFrom(body),
    deadAirEnabled: field(group, "deadAirEnabled") !== false,
    deadAirSeconds: numberAt("deadAirSeconds"),
    deadAirLevelDb: numberAt("deadAirLevelDb"),
    micLowDb: numberAt("micLowDb"),
    micHighDb: numberAt("micHighDb"),
    leveller: levellerFrom(body),
  };
}

let current = STUDIO_FALLBACK;
let reading: Promise<void> | null = null;
const listeners = new Set<() => void>();

export const studioSettings = () => current;

/** Reads the settings once, the first time the Studio needs them. A failed read is tried again the next time. Never rejects. */
export function readStudioSettings(): Promise<void> {
  // The station's request time limit keeps a slow answer from holding up going on air.
  reading ??= timedFetch("/api/station-settings", { credentials: "same-origin" })
    .then(async (response) => {
      if (response.status !== 200) throw new Error("unavailable");
      current = studioSettingsFromAnswer(await response.json());
      listeners.forEach((listener) => listener());
    })
    .catch(() => {
      reading = null;
    });
  return reading;
}

export function useStudioSettings(): StudioSettings {
  useEffect(() => void readStudioSettings(), []);
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    studioSettings,
    studioSettings,
  );
}
