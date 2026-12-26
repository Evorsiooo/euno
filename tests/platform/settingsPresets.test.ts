import { describe, expect, it } from "vitest";
import { presetsOf, SETTINGS_GROUPS, SETTINGS_GROUP_KEYS } from "../../platform/settings";

/** Appearance, the Home layout and the module switches are choices of their own, not tuning. */
const WITHOUT = new Set(["appearance", "homepage", "modules"]);

describe("ready-made setting choices", () => {
  it("every tuning group has at least two, the shipped values first", () => {
    for (const key of SETTINGS_GROUP_KEYS) {
      const presets = presetsOf(key);
      if (WITHOUT.has(key)) expect(presets, key).toEqual([]);
      else {
        expect(presets.length, key).toBeGreaterThan(1);
        expect(presets[0]?.values, key).toEqual(SETTINGS_GROUPS[key].defaults);
        expect(new Set(presets.map((preset) => preset.id)).size, key).toBe(presets.length);
      }
    }
  });

  it("every choice passes the group's own checks and differs from the others", () => {
    for (const key of SETTINGS_GROUP_KEYS) {
      const seen = new Set<string>();
      for (const preset of presetsOf(key)) {
        expect(SETTINGS_GROUPS[key].schema.safeParse(preset.values).success, `${key} ${preset.id}`).toBe(true);
        expect(preset.about, `${key} ${preset.id}`).toMatch(/\.$/);
        seen.add(JSON.stringify(preset.values));
      }
      expect(seen.size, key).toBe(presetsOf(key).length);
    }
  });
});
