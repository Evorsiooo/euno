import { describe, expect, it } from "vitest";
import { hourHeight } from "../../app/shared/ui/timetable";

const blocks = (...lengths: number[]) => lengths.map((lengthMin) => ({ lengthMin }));
/** A block's height in px: its share of an hour, less the 2 px gap under it. */
const blockPx = (lengthMin: number, rem: number) => (lengthMin / 60) * rem * 16 - 2;

describe("timetable hour height", () => {
  it("keeps a usual day on one screen with a mouse", () => {
    expect(hourHeight(blocks(60, 120), 16, false)).toBe(2.25);
  });

  it.each([30, 45, 60, 180])("gives a %s minute show a full touch target under a finger", (length) => {
    expect(blockPx(length, hourHeight(blocks(length), 16, true))).toBeGreaterThanOrEqual(44);
  });
});
