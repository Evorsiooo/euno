import { describe, expect, it } from "vitest";
import { numberProblem, rangeHint } from "../../app/shared/ui/number-field";

describe("number boxes on settings pages", () => {
  it("accepts a number inside the range and names the range otherwise", () => {
    const range = { min: 1, max: 100 };
    for (const ok of ["1", "70", " 100 "]) expect(numberProblem(ok, range, true)).toBeUndefined();
    for (const bad of ["0", "101", "", "7.5", "abc"]) expect(numberProblem(bad, range, true)).toBe("Enter a number from 1 to 100.");
    expect(numberProblem("7.5", range, false)).toBeUndefined();
  });

  it("copes with one end or none", () => {
    expect(numberProblem("-1", { min: 0 }, true)).toBe("Enter a number of at least 0.");
    expect(numberProblem("x", {}, true)).toBe("Enter a whole number.");
    expect(rangeHint({ min: 0 })).toBe("At least 0.");
    expect(rangeHint({})).toBe("");
  });
});
