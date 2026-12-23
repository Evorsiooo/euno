import { describe, expect, it } from "vitest";
import {
  draftProblem,
  draftsFrom,
  limitsBody,
  minutesFromText,
  moveItem,
  orderProviders,
  mergeOrder,
  providersFromUsage,
  voiceBody,
  voiceGroupFromSettings,
} from "../../app/features/voice-settings/model/voice";

const VOICE = { autoSwitch: true, pauseListenersWhenExhausted: true, priority: ["cloudflare", "daily"], prepareAtPercent: 70, requestTimeoutMs: 10000, joinTtlSeconds: 600 };
const row = (provider: string, used: number, metric = "voice.minutes") => ({ source: { provider, metric }, decision: { used } });
const limit = (provider: string, soft: number | null, hard: number | null, enabled = true) => ({ scope: "site", provider, metric: "voice.minutes", softLimit: soft, hardLimit: hard, enabled });

describe("voice group", () => {
  it("reads the group and refuses another shape", () => {
    expect(voiceGroupFromSettings(VOICE)?.priority).toEqual(["cloudflare", "daily"]);
    expect(voiceGroupFromSettings({ ...VOICE, autoSwitch: "yes" })).toBeNull();
    expect(voiceGroupFromSettings({ ...VOICE, priority: [1] })).toBeNull();
    expect(voiceGroupFromSettings({ ...VOICE, prepareAtPercent: "70" })).toBeNull();
    expect(voiceGroupFromSettings(null)).toBeNull();
  });

  it("sends the whole group back with only the page's own fields replaced", () => {
    const group = voiceGroupFromSettings(VOICE);
    if (group === null) throw new Error("group");
    const body = voiceBody(group, { autoSwitch: false, pauseListenersWhenExhausted: true, prepareAtPercent: 50, priority: ["daily"] });
    expect(body).toEqual({ ...VOICE, autoSwitch: false, prepareAtPercent: 50, priority: ["daily"] });
  });
});

describe("usage answer", () => {
  it("lists only the voice minutes of each provider with its limit", () => {
    const answer = { overview: { rows: [row("daily", 120), row("cloudflare", 0), row("r2", 5, "storage.bytes")] }, limits: [limit("daily", 8000, 10000), limit("daily", 1, 2, true)] };
    expect(providersFromUsage(answer)).toEqual([
      { id: "daily", used: 120, allowance: 10000, switchAt: 8000, enabled: true, window: "month" as const },
      { id: "cloudflare", used: 0, allowance: null, switchAt: null, enabled: true, window: "month" as const },
    ]);
    // Only the providers set up on the host are listed.
    expect(providersFromUsage({ ...answer, voiceProviders: ["daily"] })?.map((p) => p.id)).toEqual(["daily"]);
    expect(providersFromUsage({ ...answer, voiceProviders: [] })).toEqual([]);
  });

  it("keeps whether a stored limit is switched on, and refuses another shape", () => {
    expect(providersFromUsage({ overview: { rows: [row("daily", 1)] }, limits: [limit("daily", null, 5, false)] })?.[0]?.enabled).toBe(false);
    expect(providersFromUsage({ overview: { rows: [row("daily", -1)] }, limits: [] })).toBeNull();
    expect(providersFromUsage({ overview: {}, limits: [] })).toBeNull();
    expect(providersFromUsage(null)).toBeNull();
  });
});

describe("order and moves", () => {
  it("puts listed providers first in the admin's order, then the rest", () => {
    const list = [{ id: "livekit" }, { id: "daily" }, { id: "cloudflare" }];
    expect(orderProviders(["cloudflare", "daily", "gone"], list).map((p) => p.id)).toEqual(["cloudflare", "daily", "livekit"]);
  });

  it("moves one place and stays at either end", () => {
    expect(moveItem([1, 2, 3], 1, -1)).toEqual([2, 1, 3]);
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(moveItem([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
  });
});

describe("typed minutes", () => {
  it("reads empty as no limit, digits as a number and anything else as not valid", () => {
    expect(minutesFromText("")).toBeNull();
    expect(minutesFromText("  ")).toBeNull();
    expect(minutesFromText("10000")).toBe(10000);
    for (const bad of ["-1", "1.5", "1e3", "abc", "10 000", "1234567890123"]) expect(minutesFromText(bad)).toBeUndefined();
  });

  it("explains a row that cannot be saved", () => {
    expect(draftProblem({ id: "daily", allowance: "100", switchAt: "80" })).toBeNull();
    expect(draftProblem({ id: "daily", allowance: "", switchAt: "80" })).toBeNull();
    expect(draftProblem({ id: "daily", allowance: "100", switchAt: "101" })).toMatch(/cannot be above/);
    expect(draftProblem({ id: "daily", allowance: "x", switchAt: "" })).toMatch(/whole number/);
  });
});

describe("limits body", () => {
  const providers = [
    { id: "daily", used: 0, allowance: 10000, switchAt: 8000, enabled: true, window: "month" as const },
    { id: "livekit", used: 0, allowance: null, switchAt: null, enabled: false, window: "month" as const },
  ];

  it("sends nothing when no number changed", () => {
    expect(limitsBody(draftsFrom(providers), providers)).toEqual({ upsertLimits: [] });
  });

  it("sends only the changed provider, keeping its on or off state; empty means no limit", () => {
    const drafts = draftsFrom(providers).map((d) => (d.id === "livekit" ? { ...d, allowance: "5000", switchAt: "4000" } : d.id === "daily" ? { ...d, switchAt: "" } : d));
    expect(limitsBody(drafts, providers)).toEqual({
      upsertLimits: [
        { scope: "site", provider: "daily", metric: "voice.minutes", softLimit: null, hardLimit: 10000, enabled: true },
        { scope: "site", provider: "livekit", metric: "voice.minutes", softLimit: 4000, hardLimit: 5000, enabled: false },
      ],
    });
  });

  it("skips a row that is not valid", () => {
    expect(limitsBody([{ id: "daily", allowance: "x", switchAt: "" }], providers)).toEqual({ upsertLimits: [] });
  });
});

describe("saving the order with a provider that is not set up", () => {
  it("leaves it where it was", () => {
    expect(mergeOrder(["cloudflare", "daily", "livekit"], ["livekit", "daily"])).toEqual(["cloudflare", "livekit", "daily"]);
    expect(mergeOrder(["cloudflare"], ["daily"])).toEqual(["cloudflare", "daily"]);
  });
});
