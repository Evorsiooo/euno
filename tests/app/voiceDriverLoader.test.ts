import { describe, expect, it } from "vitest";
import { loadListenerDriver } from "../../app/features/voice-listener/model/drivers";

describe("loadListenerDriver", () => {
  it("answers null for a provider with no browser driver", async () => {
    expect(await loadListenerDriver("cloudflare-realtimekit")).toBeNull();
    expect(await loadListenerDriver("something-else")).toBeNull();
  });
});
