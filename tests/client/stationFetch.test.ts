import { describe, expect, it } from "vitest";
import { stationFetch, withWholeAddresses } from "../../packages/client/src/stationFetch";

const BASE = "https://radio.example.com";

describe("the headless player's requests", () => {
  it("go to the station, without cookies", async () => {
    const seen: { url: string; credentials: string | undefined }[] = [];
    const run = stationFetch(`${BASE}/`, () => 5, async (input, init) => {
      seen.push({ url: input instanceof Request ? input.url : input.toString(), credentials: init?.credentials });
      return Response.json({ ok: true });
    });
    await run("/api/clock", { credentials: "include" });
    expect(seen).toEqual([{ url: `${BASE}/api/clock`, credentials: "omit" }]);
  });

  it("make the station's file paths whole and leave other addresses and text alone", () => {
    const body = {
      items: [{ mediaUrl: "/media/a.mp3" }, { mediaUrl: "https://files.example.com/b.mp3" }],
      tracks: { a: { coverUrl: "//other.example.com/c.webp", title: "/slash title" } },
      commands: [{ payload: { url: "/pad.wav" } }],
    };
    expect(JSON.parse(withWholeAddresses(JSON.stringify(body), BASE))).toEqual({
      items: [{ mediaUrl: `${BASE}/media/a.mp3` }, { mediaUrl: "https://files.example.com/b.mp3" }],
      tracks: { a: { coverUrl: "//other.example.com/c.webp", title: "/slash title" } },
      commands: [{ payload: { url: `${BASE}/pad.wav` } }],
    });
  });

  it("pass on an answer that is not JSON, and failures, as they are", async () => {
    expect(withWholeAddresses("not json", BASE)).toBe("not json");
    const run = stationFetch(BASE, () => 5, async () => new Response("no", { status: 503 }));
    await expect(run("/api/timeline")).resolves.toMatchObject({ status: 503 });
  });

  it("give up after the time limit, and leave a whole address as it is", async () => {
    let url = "";
    const run = stationFetch(BASE, () => 0.01, (input, init) => {
      url = input instanceof Request ? input.url : input.toString();
      return new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    });
    await expect(run("https://files.example.com/pad.wav")).rejects.toThrow("aborted");
    expect(url).toBe("https://files.example.com/pad.wav");
  });
});
