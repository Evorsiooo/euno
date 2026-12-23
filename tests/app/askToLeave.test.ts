import { afterEach, describe, expect, it, vi } from "vitest";
import { askToLeave } from "../../app/shared/ui/unsaved";

afterEach(() => void vi.unstubAllGlobals());

describe("asking before an action that drops the screen's work", () => {
  it("carries on at once when nothing holds it, and waits when a guard does", () => {
    const window = new EventTarget();
    vi.stubGlobal("window", window);
    const carryOn = vi.fn();
    askToLeave(carryOn);
    expect(carryOn).toHaveBeenCalledTimes(1);
    window.addEventListener("euno:leave", (event) => event.preventDefault());
    askToLeave(carryOn);
    expect(carryOn).toHaveBeenCalledTimes(1);
  });
});
