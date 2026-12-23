import { describe, expect, it } from "vitest";
import { createEunoClient } from "../../packages/client/src/index";

describe("the headless client's public reads", () => {
  const client = (answer: unknown, seen: string[] = []) =>
    createEunoClient({
      baseUrl: "https://radio.example.com/",
      fetchImpl: async (input) => {
        seen.push(input instanceof Request ? input.url : input.toString());
        return Response.json(answer);
      },
    });

  it("ask the right addresses and hand back the answer", async () => {
    const seen: string[] = [];
    const answer = { ok: true, nowPlaying: {}, shows: [], timeZone: "UTC", entries: [], replays: [], next: null, replay: {} };
    const station = client(answer, seen);
    await expect(station.getNowPlaying()).resolves.toEqual(answer);
    await station.getSchedule();
    await station.getRecentHistory();
    await station.getReplays(5);
    await station.getReplay("a b");
    expect(seen.map((url) => url.replace("https://radio.example.com", ""))).toEqual([
      "/api/now-playing?channelId=default",
      "/api/schedule?channelId=default",
      "/api/history/recent?channelId=default",
      "/api/replays?channelId=default&before=5",
      "/api/replays/show?channelId=default&id=a%20b",
    ]);
  });

  it("make file addresses given as paths whole, so they do not resolve against this website", async () => {
    const answer = { ok: true, nowPlaying: { track: { coverUrl: "/media/c.webp" } } };
    await expect(client(answer).getNowPlaying()).resolves.toMatchObject({ nowPlaying: { track: { coverUrl: "https://radio.example.com/media/c.webp" } } });
    const settings = { ok: true, settings: {}, logoUrl: "/media/logo.png" };
    await expect(client(settings).getStationSettings()).resolves.toMatchObject({ logoUrl: "https://radio.example.com/media/logo.png" });
  });

  it("refuse an answer of the wrong shape", async () => {
    await expect(client({ ok: true, shows: {} }).getSchedule()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    await expect(client({ ok: false }).getNowPlaying()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });
});
