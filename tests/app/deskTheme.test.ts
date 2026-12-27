import { describe, expect, it } from "vitest";
import { themeCss } from "../../app/entities/station/colors";

describe("the DJ desk under a station's own colours", () => {
  it("takes the dark colours, whatever the page takes", () => {
    const css = themeCss({ light: { canvas: "#f6f5f1" }, dark: { canvas: "#101010" } });
    const desk = /\[data-desk\] \{ ([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(desk).toContain("--color-canvas: #101010;");
    expect(desk).not.toContain("#f6f5f1");
  });
});
