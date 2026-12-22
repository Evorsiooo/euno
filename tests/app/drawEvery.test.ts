import { afterEach, describe, expect, it, vi } from "vitest";
import { drawEvery } from "../../app/features/studio/model/level";

describe("meter redraws", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("draws every reading unless less motion is asked for, then one a second", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    expect(drawEvery(150)).toBe(1);
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    expect(drawEvery(150)).toBe(7);
    expect(drawEvery(100)).toBe(10);
  });
});
