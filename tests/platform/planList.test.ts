import { describe, expect, it } from "vitest";
import { declareCloudflareUsage } from "../../platform/adapters/cloudflare/usageSources";
import { declareDailyUsage } from "../../platform/adapters/daily";
import { declareLiveKitUsage } from "../../platform/adapters/livekit";
import { GitHubPlanFeed } from "../../platform/adapters/github/GitHubPlanFeed";
import { MetricRegistry, SqlUsageSettingsStore, newerPlans, parsePlanList, shippedPlans, type UsagePreset } from "../../platform/adapters/usage";
import shipped from "../../platform/adapters/usage/plans.json";
import { SETTINGS_GROUPS } from "../../platform/settings";
import { makePlanSource } from "../../worker/plans";
import { openTestDatabase } from "../worker/support/services";

const registry = new MetricRegistry();
declareCloudflareUsage(registry);
declareDailyUsage(registry);
declareLiveKitUsage(registry);
const built = shippedPlans("daily-free");
const daily = built[0] as UsagePreset;
const fetched = (change: Partial<UsagePreset>): readonly UsagePreset[] => [{ ...daily, checkedOn: "2099-01-01", ...change }];
const fewer = [{ metric: "voice.minutes", window: "month" as const, hardLimit: 500 }];

describe("the shipped plan list", () => {
  it("reads in full, and every plan names things that are counted", () => {
    const all = parsePlanList(shipped);
    expect(all).toHaveLength(shipped.plans.length);
    expect(newerPlans(all, all, registry)).toEqual(all);
  });

  it("leaves out entries that are not plans", () => {
    expect(parsePlanList({ plans: [daily, { id: "x" }, { ...daily, sourceUrl: "http://example.com" }] })).toEqual([daily]);
    expect(parsePlanList("nonsense")).toEqual([]);
  });
});

describe("newer plan numbers", () => {
  it("replace the shipped ones when checked no earlier", () => {
    expect(newerPlans(built, fetched({ limits: fewer }), registry)[0]?.limits).toEqual(fewer);
  });

  it("are ignored when older, for another provider, naming something uncounted, or a new plan", () => {
    for (const other of [
      fetched({ limits: fewer, checkedOn: "2000-01-01" }),
      fetched({ limits: fewer, provider: "livekit" }),
      fetched({ limits: [{ metric: "no.such", window: "month", hardLimit: 1 }] }),
      fetched({ limits: fewer, id: "another" }),
    ]) {
      expect(newerPlans(built, other, registry)).toEqual(built);
    }
  });
});

describe("reading the list", () => {
  const source = (checkEnabled: boolean, answer: unknown, calls: string[] = []) =>
    makePlanSource({
      built,
      registry,
      settings: () => Promise.resolve({ ...SETTINGS_GROUPS.updates.defaults, checkEnabled }),
      makeFeed: ({ repository, path }) => ({ latest: () => (calls.push(`${repository}/${path}`), Promise.resolve(answer)) }),
    });
  const hard = async (plans: ReturnType<typeof source>) => (await plans())[0]?.limits[0]?.hardLimit;

  it("asks the update repository once per period", async () => {
    const calls: string[] = [];
    const plans = source(true, { plans: fetched({ limits: fewer }) }, calls);
    expect(await hard(plans)).toBe(500);
    expect(await hard(plans)).toBe(500);
    expect(calls).toEqual(["Evorsiooo/euno/platform/adapters/usage/plans.json"]);
  });

  it("keeps the shipped numbers when it cannot be read", async () => {
    expect(await hard(source(true, null))).toBe(10_000);
  });

  it("makes no call with update checks off", async () => {
    const calls: string[] = [];
    expect(await hard(source(false, { plans: fetched({ limits: fewer }) }, calls))).toBe(10_000);
    expect(calls).toEqual([]);
  });

  it("answers null for a refused, redirected, oversized or unreadable file", async () => {
    for (const response of [new Response("no", { status: 404 }), new Response(null, { status: 302 }), new Response("x".repeat(200_000)), new Response("{")]) {
      const feed = new GitHubPlanFeed({ repository: "a/b", path: "p.json", timeoutMs: 1_000, fetch: () => Promise.resolve(response) });
      expect(await feed.latest()).toBeNull();
    }
  });
});

describe("the record of plans taken", () => {
  it("is merged by plan in the app database", async () => {
    const store = new SqlUsageSettingsStore(openTestDatabase());
    const numbers = (hardLimit: number) => ({ checkedOn: "2026-12-26", numbers: [{ provider: "daily", metric: "voice.minutes", softLimit: 1, hardLimit }] });
    expect(await store.loadPlanRecords()).toEqual({});
    await store.saveChange({ planRecords: { a: numbers(5) } });
    await store.saveChange({ planRecords: { b: numbers(6) } });
    await store.saveChange({ planRecords: { a: numbers(7) } });
    expect(await store.loadPlanRecords()).toEqual({ a: numbers(7), b: numbers(6) });
  });
});
