import { describe, expect, it, vi } from "vitest";
import { flush, join, joined, setup } from "./listenerVoiceHarness";

describe("listener voice switch fade", () => {
  it("fades the old room out while the new one fades in, then leaves the old one", async () => {
    const s = setup([joined(join("a", "r1", 100_000)), joined(join("b", "r2", 900_000))]);
    s.client.start();
    await flush();
    await s.advance(30_400);
    s.client.refresh();
    await flush();
    expect(s.log).toContain("volume b 0");
    expect(s.log).not.toContain("disconnect a");
    await s.advance(400);
    expect(s.log).toContain("volume a 0.5");
    expect(s.log).toContain("volume b 0.5");
    await s.advance(400);
    expect(s.log).toContain("disconnect a");
    expect(s.log.filter((l) => l.startsWith("volume b")).at(-1)).toBe("volume b 1");
    await s.client.stop();
  });

  it("leaves both rooms when the listener stops during a fade", async () => {
    const s = setup([joined(join("a", "r1", 100_000)), joined(join("b", "r2", 900_000))]);
    s.client.start();
    await flush();
    await s.advance(30_400);
    s.client.refresh();
    await flush();
    await s.client.stop();
    expect(s.log.filter((l) => l.startsWith("disconnect")).sort()).toEqual(["disconnect a", "disconnect b"]);
  });

  it("switches at once where a page cannot set the volume", async () => {
    vi.stubGlobal("document", { createElement: () => Object.defineProperty({}, "volume", { get: () => 1, set: () => undefined }) });
    try {
      const s = setup([joined(join("a", "r1", 100_000)), joined(join("b", "r2", 900_000))]);
      s.client.start();
      await flush();
      await s.advance(30_400);
      s.client.refresh();
      await flush();
      expect(s.log).toContain("disconnect a");
      await s.client.stop();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
