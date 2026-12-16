import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACCENT_FILL_LIGHTNESS, ACCENT_LABEL, MAX_ACCENT_CHROMA, MIN_ACCENT_LABEL_CONTRAST, accentLabelContrast, contrastRatio, oklchToLinearRgb } from "../../core";

describe("colour maths", () => {
  it("gives black and white the full contrast of 21", () => {
    expect(contrastRatio(oklchToLinearRgb(0, 0, 0), oklchToLinearRgb(1, 0, 0))).toBeCloseTo(21, 1);
  });

  it("gives the same colour a contrast of 1, whichever way round", () => {
    const c = oklchToLinearRgb(0.5, 0.1, 200);
    expect(contrastRatio(c, c)).toBeCloseTo(1, 5);
    expect(contrastRatio(oklchToLinearRgb(0.2, 0, 0), oklchToLinearRgb(0.9, 0, 0))).toBeCloseTo(contrastRatio(oklchToLinearRgb(0.9, 0, 0), oklchToLinearRgb(0.2, 0, 0)), 8);
  });

  it("keeps the channels inside 0 to 1 for a colour outside the screen's range", () => {
    for (const channel of oklchToLinearRgb(0.74, 0.4, 150)) expect(channel >= 0 && channel <= 1).toBe(true);
  });

  it("reads the default green label as 8.15 to 1 on the normal fill (the design guide's measured number) and about 6.5 on the darker hover fill", () => {
    const label = oklchToLinearRgb(ACCENT_LABEL.lightness, ACCENT_LABEL.chroma, 150);
    expect(contrastRatio(label, oklchToLinearRgb(ACCENT_FILL_LIGHTNESS.normal, 0.165, 150))).toBeCloseTo(8.15, 1);
    expect(accentLabelContrast(150, 0.165)).toBeCloseTo(6.53, 1);
  });

  it("keeps the label readable for every hue at the highest chroma the picker allows", () => {
    for (let hue = 0; hue < 360; hue += 5) expect(accentLabelContrast(hue, MAX_ACCENT_CHROMA)).toBeGreaterThanOrEqual(MIN_ACCENT_LABEL_CONTRAST);
  });
});

describe("the accent numbers match the style tokens", () => {
  const css = readFileSync(new URL("../../app/styles/tokens.css", import.meta.url), "utf8");
  const lightness = (token: string, theme: 0 | 1): number => {
    const line = css.split("\n").find((l) => l.trim().startsWith(`--color-${token}:`)) ?? "";
    const values = [...line.matchAll(/oklch\(([0-9.]+)%/g)].map((m) => Number(m[1]) / 100);
    return values[theme] ?? Number.NaN;
  };

  it("uses the same fill lightnesses as tokens.css", () => {
    expect(lightness("accent", 0)).toBeCloseTo(ACCENT_FILL_LIGHTNESS.normal, 5);
    expect(lightness("accent", 1)).toBeCloseTo(ACCENT_FILL_LIGHTNESS.normal, 5);
    expect(lightness("accent-hover", 0)).toBeCloseTo(ACCENT_FILL_LIGHTNESS.hoverLight, 5);
    expect(lightness("accent-hover", 1)).toBeCloseTo(ACCENT_FILL_LIGHTNESS.hoverDark, 5);
  });

  it("uses the same label ink as tokens.css", () => {
    const line = css.split("\n").find((l) => l.trim().startsWith("--color-accent-fg:")) ?? "";
    const match = /oklch\(([0-9.]+)% ([0-9.]+) /.exec(line);
    expect([Number(match?.[1]) / 100, Number(match?.[2])]).toEqual([ACCENT_LABEL.lightness, ACCENT_LABEL.chroma]);
  });

  it("counts the darker hover fill, which is the weakest, and the lighter dark-theme hover separately", () => {
    const label = oklchToLinearRgb(ACCENT_LABEL.lightness, ACCENT_LABEL.chroma, 150);
    const ratios = [ACCENT_FILL_LIGHTNESS.normal, ACCENT_FILL_LIGHTNESS.hoverLight, ACCENT_FILL_LIGHTNESS.hoverDark].map((l) => contrastRatio(label, oklchToLinearRgb(l, 0.165, 150)));
    expect(accentLabelContrast(150, 0.165)).toBe(Math.min(...ratios));
    expect(Math.min(...ratios)).toBe(ratios[1]);
  });
});
