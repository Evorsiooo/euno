import { describe, expect, it } from "vitest";
import { oklchToHex } from "../../core";

describe("reading a saved accent", () => {
  it("turns black, white and the built-in green into their hex codes", () => {
    expect(oklchToHex(0, 0, 0)).toBe("#000000");
    expect(oklchToHex(1, 0, 0)).toBe("#ffffff");
    expect(oklchToHex(0.74, 0.165, 135)).toBe("#7bc14e");
  });

  it("keeps a colour outside the screen's range a valid hex code", () => {
    expect(oklchToHex(0.74, 0.4, 150)).toMatch(/^#[0-9a-f]{6}$/);
  });
});
