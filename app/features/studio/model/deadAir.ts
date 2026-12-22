import type { LevelReader } from "./level";

export type DeadAirRules = { readonly deadAirEnabled: boolean; readonly deadAirSeconds: number; readonly deadAirLevelDb: number };

/** How often the level is looked at. Sampling detail, not a rule: the rules are the admin's. */
const LOOK_MS = 250;

export type WatchDeps = {
  readonly rules: () => DeadAirRules;
  readonly read: (track: MediaStreamTrack) => LevelReader;
  readonly now?: () => number;
  readonly every?: (work: () => void, ms: number) => () => void;
};

const defaultEvery = (work: () => void, ms: number) => {
  const id = setInterval(work, ms);
  return () => clearInterval(id);
};

/** Calls `onSilent` when an open microphone stays under the silence level for the admin's time. Returns how to stop. */
export function createDeadAirWatch({ rules, read, now = Date.now, every = defaultEvery }: WatchDeps) {
  return (track: MediaStreamTrack, onSilent: () => void): (() => void) => {
    const level = read(track);
    let quietSince: number | null = null;
    const stop = every(() => {
      const { deadAirEnabled, deadAirSeconds, deadAirLevelDb } = rules();
      const found = deadAirEnabled && track.enabled ? level.read() : null;
      if (found === null || found.rmsDb >= deadAirLevelDb) {
        quietSince = null;
        return;
      }
      quietSince ??= now();
      if (now() - quietSince < deadAirSeconds * 1000) return;
      quietSince = null;
      onSilent();
    }, LOOK_MS);
    return () => {
      stop();
      level.close();
    };
  };
}

export type DeadAirWatch = ReturnType<typeof createDeadAirWatch>;
