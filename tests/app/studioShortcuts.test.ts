import { describe, expect, it } from "vitest";
import { DEFAULT_SHORTCUTS, shortcutsFrom, takenBy } from "../../app/features/studio/model/shortcuts";

describe("shortcuts", () => {
  it("start off, with mute, skip and nine pads", () => {
    expect(DEFAULT_SHORTCUTS.on).toBe(false);
    expect(Object.keys(DEFAULT_SHORTCUTS.keys)).toHaveLength(11);
  });

  it("keeps what is stored and falls back for anything damaged", () => {
    expect(shortcutsFrom('{"on":true,"keys":{"mute":"x","skip":"two","pad-1":""}}')).toMatchObject({ on: true, keys: { mute: "x", skip: "s", "pad-1": "" } });
    expect(shortcutsFrom("{")).toEqual(DEFAULT_SHORTCUTS);
    expect(shortcutsFrom(null)).toEqual(DEFAULT_SHORTCUTS);
  });

  it("says when a key already does something else", () => {
    expect(takenBy(DEFAULT_SHORTCUTS, "skip", "M")).toBe("mute");
    expect(takenBy(DEFAULT_SHORTCUTS, "mute", "m")).toBeNull();
  });
});
