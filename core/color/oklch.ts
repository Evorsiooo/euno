/**
 * Colour maths for the station accent (ux-spec 2). Pure, so the server can refuse an accent whose button label cannot be read
 * and the Appearance page can show the measured contrast, both with the same numbers. The conversion is the standard OKLCH to
 * linear sRGB one; the contrast ratio is the WCAG 2 one.
 */
export type LinearRgb = readonly [number, number, number];

/** OKLCH (lightness 0 to 1, chroma, hue in degrees) as linear-light sRGB, each channel kept inside 0 to 1. */
export function oklchToLinearRgb(lightness: number, chroma: number, hueDegrees: number): LinearRgb {
  const h = (hueDegrees * Math.PI) / 180;
  const a = chroma * Math.cos(h);
  const b = chroma * Math.sin(h);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return [
    clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

function luminance(rgb: LinearRgb): number {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

/** WCAG 2 contrast ratio of two colours, 1 to 21. */
export function contrastRatio(a: LinearRgb, b: LinearRgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

/** The accent fill lightnesses in `app/styles/tokens.css`: normal, and on hover in the light and the dark theme. */
export const ACCENT_FILL_LIGHTNESS = { normal: 0.74, hoverLight: 0.68, hoverDark: 0.8 } as const;
/** The button label ink on the accent: a very dark tint of the accent hue. */
export const ACCENT_LABEL = { lightness: 0.21, chroma: 0.03 } as const;
/** Smallest contrast the label on the accent may have (WCAG 2 AA for normal text). */
export const MIN_ACCENT_LABEL_CONTRAST = 4.5;

/** The weakest contrast of the button label on the accent fill (normal and both hover colours) for a hue and chroma. */
export function accentLabelContrast(hueDegrees: number, chroma: number): number {
  const label = oklchToLinearRgb(ACCENT_LABEL.lightness, ACCENT_LABEL.chroma, hueDegrees);
  return Math.min(
    ...[ACCENT_FILL_LIGHTNESS.normal, ACCENT_FILL_LIGHTNESS.hoverLight, ACCENT_FILL_LIGHTNESS.hoverDark].map((fill) =>
      contrastRatio(label, oklchToLinearRgb(fill, chroma, hueDegrees)),
    ),
  );
}
