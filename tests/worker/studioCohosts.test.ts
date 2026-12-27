import { describe, expect, it, vi } from "vitest";
import { VOICE_GROUP } from "../../platform/settings";
import type { AppServices } from "../../worker/app";
import { createStudioCohosts } from "../../worker/studioCohosts";
import { VoiceShowService } from "../../worker/voiceShows";
import { seedUser } from "./support/services";
import { NOW, rig } from "./support/voiceRig";

const on = () => Promise.resolve(true);
const off = () => Promise.resolve(false);

function show() {
  const { router, store, db, events } = rig();
  let lease: { holderId: string; expiresAtUtcMs: number; epoch: number } | null = { holderId: "host", expiresAtUtcMs: NOW + 30_000, epoch: 1 };
  const clock = { now: NOW };
  const coordinator = { getLease: () => Promise.resolve(lease) };
  const voiceShows = new VoiceShowService({ router, store, coordinator, log: () => undefined, nowFn: () => clock.now });
  const cohosts = createStudioCohosts({ usage: { database: db }, coordinator, voiceShows, settings: null } as unknown as AppServices, () => clock.now);
  return { db, cohosts, voiceShows, events, clock, setLease: (next: typeof lease) => void (lease = next) };
}

describe("studio co-hosts", () => {
  it("lets a second DJ into a show with voice, counting the whole join, and lists them to its DJ only", async () => {
    const { cohosts, voiceShows, events } = show();
    expect(await cohosts.join("main", "bo", on)).toEqual({ status: "off" });
    await voiceShows.joinAsDj("main", "host", "host");
    const before = events.length;
    expect((await cohosts.join("main", "bo", on)).status).toBe("joined");
    expect(events.slice(before).map((event) => event.amount)).toEqual([VOICE_GROUP.defaults.joinTtlSeconds / 60]);
    expect(await cohosts.list("main", "host")).toEqual([{ userId: "bo", username: null }]);
    expect(await cohosts.list("main", "bo")).toBeNull();
    expect(await cohosts.join("main", "host", on)).toEqual({ status: "ended" });
  });

  it("lets in someone who is not on the show only once its DJ invites them", async () => {
    const { db, cohosts, voiceShows } = show();
    await seedUser({ usage: { database: db } } as unknown as Parameters<typeof seedUser>[0], "bo", "dj");
    await seedUser({ usage: { database: db } } as unknown as Parameters<typeof seedUser>[0], "lee", "listener");
    await voiceShows.joinAsDj("main", "host", "host");
    expect(await cohosts.join("main", "bo", off)).toEqual({ status: "refused" });
    expect(await cohosts.invite("main", "bo", "bo")).toBe("not_live");
    expect(await cohosts.invite("main", "host", "lee")).toBe("unknown");
    expect(await cohosts.invite("main", "host", "nobody")).toBe("unknown");
    expect(await cohosts.invite("main", "host", "bo")).toBe("invited");
    expect((await cohosts.join("main", "bo", off)).status).toBe("joined");
    await cohosts.remove("main", "host", "bo");
    expect(await cohosts.join("main", "bo", off)).toEqual({ status: "refused" });
    await cohosts.invite("main", "host", "bo");
    expect((await cohosts.join("main", "bo", off)).status).toBe("joined");
  });

  it("tells a co-host where the voice is, and keeps their place when a renewal gets no join", async () => {
    const { cohosts, voiceShows } = show();
    await voiceShows.joinAsDj("main", "host", "host");
    await cohosts.join("main", "bo", on);
    expect(await cohosts.state("main", "bo")).toEqual({ in: true, activeProviderId: "a", plan: "stay", listenersPaused: false });
    await voiceShows.end("main");
    expect(await cohosts.join("main", "bo", on)).toEqual({ status: "off" });
    expect(await cohosts.list("main", "host")).toHaveLength(1);
  });

  it("keeps a removed co-host out of that show but not the next, and only the DJ removes", async () => {
    const { cohosts, voiceShows, setLease } = show();
    await voiceShows.joinAsDj("main", "host", "host");
    await cohosts.join("main", "bo", on);
    expect(await cohosts.remove("main", "bo", "bo")).toBe(false);
    expect(await cohosts.remove("main", "host", "bo")).toBe(true);
    expect(await cohosts.state("main", "bo")).toEqual({ in: false });
    expect(await cohosts.join("main", "bo", on)).toEqual({ status: "refused" });
    await cohosts.leave("main", "bo");
    expect(await cohosts.join("main", "bo", on)).toEqual({ status: "refused" });
    setLease({ holderId: "host", expiresAtUtcMs: NOW + 30_000, epoch: 2 });
    await voiceShows.joinAsDj("main", "host", "host");
    expect((await cohosts.join("main", "bo", on)).status).toBe("joined");
  });

  it("puts a removed co-host out of the provider's room, not only out of the list", async () => {
    const { cohosts, voiceShows } = show();
    const put = vi.spyOn(voiceShows, "removeFrom");
    await voiceShows.joinAsDj("main", "host", "host");
    const joined = await cohosts.join("main", "bo", on);
    if (joined.status !== "joined") throw new Error("not joined");
    await cohosts.remove("main", "host", "bo");
    expect(put).toHaveBeenCalledWith(joined.join.providerId, joined.join.roomRef, { participantId: "bo", memberId: joined.join.memberId ?? null });
  });

  it("removes every join they had, also from before they left and came back", async () => {
    const { cohosts, voiceShows } = show();
    const put = vi.spyOn(voiceShows, "removeFrom");
    await voiceShows.joinAsDj("main", "host", "host");
    await cohosts.join("main", "bo", on);
    await cohosts.leave("main", "bo");
    expect(await cohosts.list("main", "host")).toEqual([]);
    expect(put).not.toHaveBeenCalled();
    await cohosts.join("main", "bo", on);
    await cohosts.remove("main", "host", "bo");
    expect(put).toHaveBeenCalled();
  });

  it("does not put out someone who only left while their join was being made", async () => {
    const { cohosts, voiceShows } = show();
    const put = vi.spyOn(voiceShows, "removeFrom");
    await voiceShows.joinAsDj("main", "host", "host");
    const join = voiceShows.joinAsCohost.bind(voiceShows);
    vi.spyOn(voiceShows, "joinAsCohost").mockImplementation(async (channelId, userId) => {
      const outcome = await join(channelId, userId);
      await cohosts.leave(channelId, userId);
      return outcome;
    });
    expect(await cohosts.join("main", "bo", on)).toEqual({ status: "ended" });
    expect(put).not.toHaveBeenCalled();
  });

  it("stops at the admin's number, and frees the place of one who left or went quiet", async () => {
    const { cohosts, voiceShows, clock } = show();
    await voiceShows.joinAsDj("main", "host", "host");
    for (let i = 0; i < VOICE_GROUP.defaults.maxCohosts; i += 1) await cohosts.join("main", `dj${i}`, on);
    expect(await cohosts.join("main", "late", on)).toEqual({ status: "refused" });
    expect((await cohosts.join("main", "dj0", on)).status).toBe("joined");
    await cohosts.leave("main", "dj0");
    expect((await cohosts.join("main", "late", on)).status).toBe("joined");
    clock.now += (VOICE_GROUP.defaults.cohostGoneSeconds + 1) * 1_000;
    expect(await cohosts.list("main", "host")).toEqual([]);
  });

  it("does not let a co-host who went quiet come back past the number without joining again", async () => {
    const { cohosts, voiceShows, clock } = show();
    await voiceShows.joinAsDj("main", "host", "host");
    await cohosts.join("main", "quiet", on);
    clock.now += (VOICE_GROUP.defaults.cohostGoneSeconds + 1) * 1_000;
    for (let i = 0; i < VOICE_GROUP.defaults.maxCohosts; i += 1) await cohosts.join("main", `dj${i}`, on);
    expect(await cohosts.state("main", "quiet")).toEqual({ in: false });
    expect(await cohosts.join("main", "quiet", on)).toEqual({ status: "refused" });
    expect(await cohosts.list("main", "host")).toHaveLength(VOICE_GROUP.defaults.maxCohosts);
  });

  it("gives the place back when no join comes of it, and leaves ending the voice to the show's DJ", async () => {
    const { cohosts, voiceShows } = show();
    expect(await cohosts.join("main", "bo", on)).toEqual({ status: "off" });
    expect(await cohosts.list("main", "host")).toEqual([]);
    await voiceShows.joinAsDj("main", "host", "host");
    expect(await voiceShows.endBy("main", "bo")).toBe(false);
    expect((await cohosts.join("main", "bo", on)).status).toBe("joined");
    expect(await voiceShows.endBy("main", "host")).toBe(true);
  });
});
