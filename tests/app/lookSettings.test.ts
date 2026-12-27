import { previewStyle } from "../../app/features/look-settings/model/previewStyle";
import { placeBlock } from "../../app/features/look-settings/model/homepage";
import { describe, expect, it } from "vitest";
import { NO_THEME, THEME_PRESETS } from "../../core";
import { appearanceFromSettings, presetOf, problemsOf, withColor } from "../../app/features/look-settings/model/appearance";
import { homepageFromSettings, linksForSave, linksLookValid, moveBlock } from "../../app/features/look-settings/model/homepage";

const BLOCKS = ["live", "nowPlaying", "upNext", "recent", "links"].map((id) => ({ id, enabled: true }));

describe("appearance form", () => {
  const saved = { colors: { light: { accent: "#123456" }, dark: {} }, themeDefault: "light", typePreset: "plain", design: "design-poster" };

  it("reads the group and refuses another shape", () => {
    expect(appearanceFromSettings(saved)).toEqual(saved);
    expect(appearanceFromSettings({ ...saved, colors: "green" })).toBeNull();
    expect(appearanceFromSettings({ ...saved, themeDefault: "sepia" })).toBeNull();
    expect(appearanceFromSettings(null)).toBeNull();
  });

  it("stores only the colours that differ from the built-in ones", () => {
    const changed = withColor(NO_THEME, "dark", "side", "#101010");
    expect(changed).toEqual({ light: {}, dark: { side: "#101010" } });
    expect(withColor(changed, "dark", "side", null)).toEqual(NO_THEME);
    expect(withColor(NO_THEME, "light", "panel", "#ffffff")).toEqual(NO_THEME);
  });

  it("knows a ready-made theme from the owner's own colours", () => {
    expect(presetOf(NO_THEME, THEME_PRESETS)?.id).toBe("default");
    expect(presetOf(THEME_PRESETS[2]!.colors, THEME_PRESETS)?.id).toBe(THEME_PRESETS[2]!.id);
    expect(presetOf(withColor(NO_THEME, "light", "accent", "#000000"), THEME_PRESETS)).toBeUndefined();
  });

  it("says which text cannot be read, in words", () => {
    expect(problemsOf(NO_THEME)).toEqual([]);
    expect(problemsOf(withColor(NO_THEME, "light", "text", "#ffffff"))).toContain('Light: "Text" is hard to read on "Panels".');
  });
});

describe("homepage form", () => {
  it("reads blocks and links, and refuses an unknown block or another shape", () => {
    expect(homepageFromSettings({ blocks: BLOCKS, links: [{ label: "A", url: "https://a.test" }] })?.links).toEqual([{ label: "A", url: "https://a.test" }]);
    expect(homepageFromSettings({ blocks: [{ id: "ads", enabled: true }], links: [] })).toBeNull();
    expect(homepageFromSettings({ blocks: [{ id: "live", enabled: "yes" }], links: [] })).toBeNull();
    expect(homepageFromSettings({ blocks: BLOCKS, links: [{ label: 1, url: "x" }] })).toBeNull();
    expect(homepageFromSettings({ blocks: BLOCKS })).toBeNull();
  });

  it("moves a block one place and stops at either end", () => {
    const blocks = homepageFromSettings({ blocks: BLOCKS, links: [] })?.blocks ?? [];
    expect(moveBlock(blocks, 1, -1).map((b) => b.id)).toEqual(["nowPlaying", "live", "upNext", "recent", "links"]);
    expect(moveBlock(blocks, 3, 1).map((b) => b.id)).toEqual(["live", "nowPlaying", "upNext", "links", "recent"]);
    expect(moveBlock(blocks, 0, -1)).toBe(blocks);
    expect(moveBlock(blocks, 4, 1)).toBe(blocks);
    expect(blocks.map((b) => b.id)).toEqual(["live", "nowPlaying", "upNext", "recent", "links"]);
  });

  it("drops empty link rows, trims the rest and checks what the server will check", () => {
    expect(linksForSave([{ label: " ", url: "" }, { label: " A ", url: " https://a.test " }])).toEqual([{ label: "A", url: "https://a.test" }]);
    expect(linksLookValid([{ label: "", url: "" }])).toBe(true);
    expect(linksLookValid([{ label: "A", url: "https://a.test" }, { label: "B", url: "http://b.test" }])).toBe(true);
    for (const bad of [{ label: "A", url: "" }, { label: "", url: "https://a.test" }, { label: "A", url: "javascript:alert(1)" }, { label: "A", url: "not a url" }, { label: "x".repeat(61), url: "https://a.test" }, { label: "A", url: `https://a.test/${"a".repeat(300)}` }]) {
      expect(linksLookValid([bad])).toBe(false);
    }
  });
});

describe("the preview of a draft look", () => {
  const look = { colors: NO_THEME, themeDefault: "system", typePreset: "standard", design: "design-stage" } as const;

  it("shows the mode being edited and leaves the lettering alone for the standard choice", () => {
    expect(previewStyle(look, "dark")).toContain("color-scheme: dark !important");
    expect(previewStyle(look, "light")).not.toContain("--font-");
  });

  it("swaps the fonts for the other lettering choices", () => {
    expect(previewStyle({ ...look, typePreset: "plain" }, "light")).toContain("--font-display: var(--font-sans)");
    expect(previewStyle({ ...look, typePreset: "device" }, "light")).toContain("--font-sans: system-ui");
  });
});

describe("dragging a homepage block", () => {
  it("moves it to where it is dropped, and ignores a row that is not there", () => {
    expect(placeBlock(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(placeBlock(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(placeBlock(["a", "b"], 5, 0)).toEqual(["a", "b"]);
  });
});
