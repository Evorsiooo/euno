import { describe, expect, it, vi } from "vitest";
import { adaptiveAutoDjServerModule } from "../../modules/adaptive-autodj/server";
import { analyticsServerModule } from "../../modules/analytics/server";
import { busyness } from "../../modules/adaptive-autodj/server/busyness";
import { busynessOf, voteFactor, weighted, type Weighting } from "../../modules/adaptive-autodj/weights";
import { SERVER_MODULES } from "../../modules/server";
import type { TrackCandidate, TrackSelectionContext, TrackSelector } from "../../core";
import { applyMigrations } from "../../platform/db/migrator";
import { moduleAdjustments, moduleContext, moduleMigrations } from "../../worker/modules";
import { makeServices } from "../worker/support/services";

const plain: Weighting = { strength: 0.5, doubtVotes: 0, busyness: 0, busyBoost: 1 };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe("likes in the Auto-DJ", () => {
  it("raises liked songs, lowers disliked ones and leaves the rest alone", () => {
    expect(voteFactor({ likes: 4, dislikes: 0 }, plain)).toBe(1.5);
    expect(voteFactor({ likes: 0, dislikes: 4 }, plain)).toBe(0.5);
    expect(voteFactor(undefined, plain)).toBe(1);
    expect(voteFactor({ likes: 1, dislikes: 0 }, { ...plain, doubtVotes: 4 })).toBeCloseTo(1.1);
  });

  it("counts them for more in a busy hour, never past double", () => {
    expect(voteFactor({ likes: 4, dislikes: 0 }, { ...plain, busyness: 1 })).toBe(2);
    expect(voteFactor({ likes: 4, dislikes: 0 }, { ...plain, strength: 1, busyness: 1 })).toBe(2);
    expect([busynessOf(10, 0), busynessOf(5, 10), busynessOf(15, 10), busynessOf(40, 10)]).toEqual([0, 0, 0.5, 1]);
  });

  it("changes the weights the usual selector sees, jingles aside", () => {
    const seen: number[] = [];
    const inner: TrackSelector = { id: "base", selectNextTrack: (context) => (seen.push(...context.candidates.map((c) => c.weight)), null) };
    const track = (trackId: string, isJingle: boolean) => ({ trackId, weight: 1, isJingle }) as TrackCandidate;
    const scores = new Map([["a", { likes: 2, dislikes: 0 }], ["j", { likes: 2, dislikes: 0 }]]);
    weighted(inner, scores, plain).selectNextTrack({ candidates: [track("a", false), track("b", false), track("j", true)] } as unknown as TrackSelectionContext);
    expect(seen).toEqual([1.5, 1, 1]);
  });

  it("finds the hour that is usually busy, in one read however many days", async () => {
    const services = makeServices();
    await applyMigrations(services.usage.database, moduleMigrations(SERVER_MODULES));
    const database = services.usage.database;
    const now = 100 * DAY;
    // Ten listeners at this hour yesterday and two days ago, nobody for the rest of the day.
    for (const at of [now - DAY, now - 2 * DAY + HOUR / 2, now - 3 * DAY + 2 * HOUR]) {
      await database.execute("INSERT INTO analytics_beats (channel_id, start_ms, seconds, area, offset_hours, beats) VALUES ('default', ?, 3600, 'Europe', 1, 10)", [at]);
    }
    const audience = analyticsServerModule.signals?.(moduleContext(services, SERVER_MODULES)).audience;
    if (audience === undefined) throw new Error("no audience");
    const reads = vi.spyOn(database, "query");
    expect(await audience.hourAndDay("default", now, 2)).toEqual({ hourSeconds: 72_000, daySeconds: 36_000 });
    expect(await busyness(audience, "default", now, 1)).toBe(1);
    expect(await busyness(audience, "other", now, 28)).toBe(0);
    expect(reads).toHaveBeenCalledTimes(3);
  });

  it("changes nothing until there are votes, and needs its two helpers on", async () => {
    const services = makeServices();
    await applyMigrations(services.usage.database, moduleMigrations(SERVER_MODULES));
    await services.settings.save("modules", { enabled: ["analytics", "reactions", "adaptive-autodj"] });
    const fill = { nowUtcMs: 100 * DAY, trackIds: ["a"] };
    expect(await moduleAdjustments(services, SERVER_MODULES, fill)).toHaveLength(0);
    await services.usage.database.execute("INSERT INTO reactions_votes (target_kind, target_id, voter, sender, value, at_utc_ms) VALUES ('track', 'a', 'v', 's', 1, 1)");
    expect(await moduleAdjustments(services, SERVER_MODULES, fill)).toHaveLength(1);
    expect(adaptiveAutoDjServerModule.manifest.requires).toEqual(["reactions", "analytics"]);
  });
});
