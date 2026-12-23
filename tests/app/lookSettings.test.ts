import { previewStyle } from "../../app/features/look-settings/model/previewStyle";
import { placeBlock } from "../../app/features/look-settings/model/homepage";
import { describe, expect, it } from "vitest";
import { appearanceFromSettings, labelContrast, roundTo } from "../../app/features/look-settings/model/appearance";
import { homepageFromSettings, linksForSave, linksLookValid, moveBlock } from "../../app/features/look-settings/model/homepage";

const BLOCKS = ["live", "nowPlaying", "upNext", "recent", "links"].map((id) => ({ id, enabled: true }));

describe("appearance form", () => {
  it("reads the group and refuses another shape", () => {
    expect(appearanceFromSettings({ accentHue: 150, accentChroma: 0.165, themeDefault: "light", typePreset: "plain" })).toEqual({ accentHue: 150, accentChroma: 0.165, themeDefault: "light", typePreset: "plain" });
    expect(appearanceFromSettings({ accentHue: "150", accentChroma: 0.1, themeDefault: "light" })).toBeNull();
    expect(appearanceFromSettings({ accentHue: 1, accentChroma: 0.1, themeDefault: "sepia" })).toBeNull();
    expect(appearanceFromSettings(null)).toBeNull();
  });

  it("measures the label contrast and says whether the server will accept it", () => {
    expect(labelContrast({ accentHue: 150, accentChroma: 0.165 }).readable).toBe(true);
    expect(labelContrast({ accentHue: 150, accentChroma: 0.165 }).ratio).toBeGreaterThan(6);
    for (let hue = 0; hue < 360; hue += 30) expect(labelContrast({ accentHue: hue, accentChroma: 0.17 }).readable).toBe(true);
  });

  it("rounds slider values to their step", () => {
    expect(roundTo(0.1 + 0.2, 0.005)).toBe(0.3);
    expect(roundTo(149.6, 1)).toBe(150);
    expect(roundTo(0.0024, 0.005)).toBe(0);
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
  const look = { accentHue: 200, accentChroma: 0.1, themeDefault: "system", typePreset: "standard" } as const;

  it("sets the draft's colour and leaves the lettering alone for the standard choice", () => {
    expect(previewStyle(look)).toContain("--station-accent-hue: 200 !important");
    expect(previewStyle(look)).toContain("color-scheme: light dark");
    expect(previewStyle(look)).not.toContain("--font-");
  });

  it("swaps the fonts for the other lettering choices", () => {
    expect(previewStyle({ ...look, typePreset: "plain" })).toContain("--font-display: var(--font-sans)");
    expect(previewStyle({ ...look, typePreset: "device" })).toContain("--font-sans: system-ui");
  });
});

describe("dragging a homepage block", () => {
  it("moves it to where it is dropped, and ignores a row that is not there", () => {
    expect(placeBlock(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(placeBlock(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(placeBlock(["a", "b"], 5, 0)).toEqual(["a", "b"]);
  });
});
