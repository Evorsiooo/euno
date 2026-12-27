import { describe, expect, it } from "vitest";
import { bandSlices, SLICES_PER_SECOND } from "../../app/features/studio/model/waveform";

const RATE = 11_025;
const tone = (hz: number, seconds: number) => Float32Array.from({ length: RATE * seconds }, (_, i) => Math.sin((2 * Math.PI * hz * i) / RATE));
const loudest = (values: Uint8Array) => values.reduce((top, v) => Math.max(top, v), 0);

describe("the desk's waveform", () => {
  it("has a slice for every fiftieth of a second, and puts a low tone and a high tone in their own bands", async () => {
    const low = await bandSlices(tone(60, 2), RATE);
    const high = await bandSlices(tone(5_000, 2), RATE);
    expect(low.low.length).toBeGreaterThanOrEqual(2 * SLICES_PER_SECOND);
    expect(loudest(low.low)).toBeGreaterThan(loudest(low.high) * 4);
    expect(loudest(high.high)).toBeGreaterThan(loudest(high.low) * 2);
  });

  it("is empty for no sound at all, and takes turns on a long track", async () => {
    expect((await bandSlices(new Float32Array(0), RATE)).low).toHaveLength(0);
    let turns = 0;
    await bandSlices(new Float32Array(RATE * 45), RATE, async () => void (turns += 1));
    expect(turns).toBe(3);
  });
});
