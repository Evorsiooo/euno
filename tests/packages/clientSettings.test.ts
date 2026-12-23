import { describe, expect, it } from "vitest";
import { createEunoClient } from "../../packages/client/src";

describe("@euno/client station clock settings", () => {
  const station = { ok: true, settings: { clocks: { clientTimeoutMs: 40, clientMinTimeoutMs: 20, clientClockSamples: 5 } } };
  /** Answers the settings and the clock at once; a health read never answers. */
  const fake = (settings: unknown) => {
    const seen = { clockReads: 0 };
    const fetchImpl: typeof fetch = (input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (url.includes("/api/station-settings")) return Promise.resolve(Response.json(settings));
      if (url.includes("/api/clock")) {
        seen.clockReads += 1;
        return Promise.resolve(Response.json({ ok: true, channelId: "default", serverTimeUtcMs: 1_000 }));
      }
      return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    };
    return { seen, fetchImpl };
  };

  it("uses the station's values once it has read them", async () => {
    const { seen, fetchImpl } = fake(station);
    const client = createEunoClient({ baseUrl: "http://x", fetchImpl });
    await client.syncClock();
    expect(seen.clockReads).toBe(3);
    await client.getStationSettings();
    seen.clockReads = 0;
    await client.syncClock();
    expect(seen.clockReads).toBe(5);
    await expect(client.getHealth()).rejects.toMatchObject({ code: "TIMEOUT", message: "Health request timed out after 40ms" });
  });

  it("keeps what the integrator set", async () => {
    const { seen, fetchImpl } = fake(station);
    const client = createEunoClient({ baseUrl: "http://x", fetchImpl, timeoutMs: 30, minTimeoutMs: 25, clockSamples: 2 });
    await client.getStationSettings();
    await client.syncClock();
    expect(seen.clockReads).toBe(2);
    await expect(client.getHealth()).rejects.toMatchObject({ message: "Health request timed out after 30ms" });
  });

  it("applies the station's floor to an integrator's shorter limit", async () => {
    const { fetchImpl } = fake(station);
    const client = createEunoClient({ baseUrl: "http://x", fetchImpl, timeoutMs: 1, minTimeoutMs: undefined });
    await client.getStationSettings();
    await expect(client.getHealth()).rejects.toMatchObject({ message: "Health request timed out after 20ms" });
  });

  it("ignores values that are not whole numbers in range, and a failed read", async () => {
    const { seen, fetchImpl } = fake({ ok: true, settings: { clocks: { clientTimeoutMs: -1, clientMinTimeoutMs: "9", clientClockSamples: 51 } } });
    const client = createEunoClient({ baseUrl: "http://x", fetchImpl, timeoutMs: 600 });
    await client.getStationSettings();
    await client.syncClock();
    expect(seen.clockReads).toBe(3);
    const broken = fake({ ok: false });
    const other = createEunoClient({ baseUrl: "http://x", fetchImpl: broken.fetchImpl });
    await expect(other.getStationSettings()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    await other.syncClock();
    expect(broken.seen.clockReads).toBe(3);
  });
});
