import { describe, expect, it } from "vitest";
import { cleanTags, pickAlbum } from "../../core";
import { lookUpAlbum, type LookupSettings } from "../../worker/catalogLookup";

const empty = { title: "", artist: "", album: "" };

describe("tidying tags", () => {
  it("drops video labels and stray spacing, and keeps what names the song", () => {
    expect(cleanTags({ title: "  Night   Drive (Official Music Video) [HD]", artist: " Aya ", album: "" }, "x")).toEqual({ title: "Night Drive", artist: "Aya", album: "" });
    expect(cleanTags({ ...empty, title: "Night Drive (Radio Edit)" }, "x").title).toBe("Night Drive (Radio Edit)");
    expect(cleanTags({ ...empty, title: "(Audio)" }, "x").title).toBe("(Audio)");
  });
  it("reads the file name where there is no title", () => {
    expect(cleanTags(empty, "03 - Aya - Night_Drive")).toEqual({ title: "Night_Drive", artist: "Aya", album: "" });
    expect(cleanTags(empty, "07_night_drive_(lyrics)").title).toBe("07 night drive");
    expect(cleanTags(empty, "12. Night Drive").title).toBe("Night Drive");
    expect(cleanTags({ ...empty, artist: "Bo" }, "Aya - Night Drive")).toEqual({ title: "Aya - Night Drive", artist: "Bo", album: "" });
    expect(cleanTags(empty, "1999").title).toBe("1999");
  });
});

const release = (title: string, date: string, extra: object = {}) => ({ title, date, status: "Official", "release-group": { "primary-type": "Album" }, ...extra });
const answer = (score: number, ...releases: object[]) => ({ recordings: [{ score, title: "Night Drive", "artist-credit": [{ name: "Aya" }], releases }] });
const want = { title: "night drive", artist: "AYA", minScore: 95 };

describe("the catalog's album", () => {
  it("takes the earliest official album, never a bootleg or a compilation", () => {
    const found = pickAlbum(
      answer(100, release("Bootleg", "1990", { status: "Bootleg" }), release("Hits", "1991", { "release-group": { "primary-type": "Album", "secondary-types": ["Compilation"] } }), release("Reissue", "2004"), release("Roads", "2001")),
      want,
    );
    expect(found).toBe("Roads");
  });
  it("gives nothing for a weak or different match, or an answer it does not understand", () => {
    expect(pickAlbum(answer(80, release("Roads", "2001")), want)).toBeNull();
    expect(pickAlbum(answer(100, release("Roads", "2001")), { ...want, artist: "Bo" })).toBeNull();
    expect(pickAlbum({ error: "busy" }, want)).toBeNull();
  });
});

describe("asking the catalog", () => {
  const settings: LookupSettings = { catalogLookup: true, catalogContact: "admin@example.org", catalogMinScore: 95, catalogTimeoutSeconds: 5 };
  const ask = async (over: Partial<LookupSettings>, respond: () => Response) => {
    const calls: { url: string; agent: string }[] = [];
    const album = await lookUpAlbum(
      {
        settings: async () => ({ ...settings, ...over }),
        log: () => undefined,
        fetch: async (url, init) => {
          calls.push({ url, agent: (init.headers as Record<string, string>)["user-agent"] ?? "" });
          return respond();
        },
      },
      'Night "Drive"',
      "Aya",
    );
    return { album, calls };
  };
  it("names itself with the contact and quotes what it searches for", async () => {
    const { calls } = await ask({}, () => Response.json({}));
    expect(calls[0]?.agent).toBe("Euno/1.0 ( admin@example.org )");
    expect(new URL(calls[0]!.url).searchParams.get("query")).toBe('recording:"Night \\"Drive\\"" AND artist:"Aya"');
  });
  it("asks nothing while off or without a contact, and takes a refusal quietly", async () => {
    expect((await ask({ catalogLookup: false }, () => Response.json({}))).calls).toEqual([]);
    expect((await ask({ catalogContact: "  " }, () => Response.json({}))).calls).toEqual([]);
    expect((await ask({}, () => new Response("busy", { status: 503 }))).album).toBeNull();
  });
});
