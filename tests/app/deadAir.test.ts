import { describe, expect, it, vi } from "vitest";
import { createDeadAirWatch, type DeadAirRules } from "../../app/features/studio/model/deadAir";
import { levelOf, type Level } from "../../app/features/studio/model/level";
import { studioSettingsFromAnswer, STUDIO_FALLBACK } from "../../app/features/studio/model/studioSettings";
import { SETTINGS_GROUPS } from "../../platform/settings";

function setup(rules: Partial<DeadAirRules> = {}) {
  let now = 0;
  let look = () => {};
  let level: Level | null = { rmsDb: -90, peakDb: -90 };
  const track = { enabled: true } as MediaStreamTrack;
  const onSilent = vi.fn();
  const watch = createDeadAirWatch({
    rules: () => ({ deadAirEnabled: true, deadAirSeconds: 8, deadAirLevelDb: -50, ...rules }),
    read: () => ({ read: () => level, close: () => {} }),
    now: () => now,
    every: (work) => ((look = work), () => {}),
  });
  watch(track, onSilent);
  const after = (ms: number) => {
    now += ms;
    look();
  };
  return { after, onSilent, track, hear: (next: Level | null) => (level = next) };
}

describe("dead air", () => {
  it("speaks up only after the admin's time of silence in a row", () => {
    const t = setup();
    t.after(0);
    t.after(7_000);
    t.hear({ rmsDb: -20, peakDb: -10 });
    t.after(500);
    t.hear({ rmsDb: -90, peakDb: -90 });
    t.after(500);
    t.after(7_900);
    expect(t.onSilent).not.toHaveBeenCalled();
    t.after(100);
    expect(t.onSilent).toHaveBeenCalledTimes(1);
  });

  it("counts nothing while muted, while there is no reading, or when switched off", () => {
    const muted = setup();
    muted.track.enabled = false;
    const unknown = setup();
    unknown.hear(null);
    const off = setup({ deadAirEnabled: false });
    for (const t of [muted, unknown, off]) {
      t.after(0);
      t.after(60_000);
      expect(t.onSilent).not.toHaveBeenCalled();
    }
  });

  it("measures average and loudest level", () => {
    expect(levelOf(new Float32Array([1, -1])).rmsDb).toBeCloseTo(0);
    expect(levelOf(new Float32Array([0, 0]))).toEqual({ rmsDb: -90, peakDb: -90 });
    expect(levelOf(new Float32Array([0.5, 0])).peakDb).toBeCloseTo(-6.02, 1);
  });

  it("starts from the same values as the server", () => {
    expect(studioSettingsFromAnswer({ settings: { studioDefaults: SETTINGS_GROUPS.studioDefaults.defaults } })).toEqual(STUDIO_FALLBACK);
  });
});
