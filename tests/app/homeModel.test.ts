import { describe, expect, it } from "vitest";
import { HOME_FALLBACK, homeFromAnswer, upNextFromAnswer, webAddress } from "../../app/features/home/model/homeModel";

describe("home model", () => {
  it("only links to web addresses", () => {
    expect(webAddress("https://example.com/a")).toBe("https://example.com/a");
    expect(webAddress("javascript:alert(1)")).toBeNull();
    expect(webAddress("not an address")).toBeNull();
  });

  it("keeps the station's order, leaves out bad links and falls back on a bad answer", () => {
    const home = homeFromAnswer({ settings: { homepage: { blocks: [{ id: "links", enabled: true }, { id: "live", enabled: false }, { id: "odd" }], links: [{ label: "Shop", url: "https://example.com" }, { label: "Bad", url: "javascript:x" }] } } });
    expect(home.blocks).toEqual([{ id: "links", enabled: true }, { id: "live", enabled: false }]);
    expect(home.links.map((link) => link.label)).toEqual(["Shop"]);
    expect(homeFromAnswer(null)).toEqual(HOME_FALLBACK);
  });

  it("names the next three shows that have not started", () => {
    const shows = [1, 2, 3, 4, 5].map((n) => ({ showId: "s", title: `Show ${n}`, startUtcMs: n * 100, hosts: [] }));
    expect(upNextFromAnswer({ shows }, 100)?.map((show) => show.title)).toEqual(["Show 2", "Show 3", "Show 4"]);
  });
});
