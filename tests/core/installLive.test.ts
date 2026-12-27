import { describe, expect, it } from "vitest";
import { isLive } from "../../core/install/installer";
import { newJob } from "../../core/install/job";

const running = (version: string, clock?: string) => ({ version, modules: new Map(clock === undefined ? [] : [["clock", clock]]) });

describe("whether an install is live", () => {
  it("is so once the build holds the version asked for, or a newer one", () => {
    const update = newJob("update", "0.3.0", null, 0);
    expect(isLive(running("0.2.0"), update)).toBe(false);
    expect(isLive(running("0.3.0"), update)).toBe(true);
    expect(isLive(running("0.4.0"), update)).toBe(true);
  });

  it("goes by the module's own version for a module", () => {
    const module = newJob("module", "clock", "1.1.0", 0);
    expect(isLive(running("9.0.0"), module)).toBe(false);
    expect(isLive(running("1.0.0", "1.0.0"), module)).toBe(false);
    expect(isLive(running("1.0.0", "1.2.0"), module)).toBe(true);
    expect(isLive(running("1.0.0", "2"), newJob("module", "clock", "2", 0))).toBe(true);
    expect(isLive(running("1.0.0", "1"), newJob("module", "clock", "2", 0))).toBe(false);
  });
});
