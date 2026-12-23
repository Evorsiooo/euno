import { describe, expect, it, vi } from "vitest";
import { applyServerCommand } from "../../core/studio/snapshot";
import { createStudioSnapshot, STUDIO_PROTOCOL_VERSION, type StudioCommand, type StudioSnapshot } from "../../core";
import { makeDeskAir, type DeskAirDeps } from "../../worker/deskAir";

type Body = Pick<StudioCommand, "type" | "payload">;

/** The desk after these commands, each taking effect at its time. */
function desk(...commands: readonly (readonly [number, Body])[]): StudioSnapshot {
  return commands.reduce(
    (state, [at, body], seq) => applyServerCommand(state, { version: STUDIO_PROTOCOL_VERSION, channelId: "default", sessionId: "s", seq: seq + 1, sentAtUtcMs: at, actorId: "dj", ...body } as StudioCommand, { holdMs: 8_000, loadedMs: 60_000 }),
    createStudioSnapshot(),
  );
}

const load = [1_000, { type: "deck.load", payload: { deckId: "A", trackId: "a" } }] as const;
const play = [2_000, { type: "deck.play", payload: { deckId: "A", positionMs: 0 } }] as const;
const fader = [3_000, { type: "crossfader.set", payload: { position: -0.5, curve: "linear" } }] as const;
const pause = [50_000, { type: "deck.pause", payload: { deckId: "A", positionMs: 48_000 } }] as const;

const AUTO = { title: "Rotation song", artist: "Someone else", album: "", durationMs: 45_000, startedAtUtcMs: 500 };

function setup(now = 10_000, snapshot = desk(load, play), hidden = false) {
  const history = { heard: vi.fn(async () => undefined), dropUnheard: vi.fn(async () => undefined) };
  const track = async (id: string) => (id === "a" ? { id, title: "Desk song", artist: "Someone", durationMs: 60_000 } : null);
  const deps = {
    library: { track, hidden: async () => hidden, coverUrls: async () => new Map([["a", "/cover.png"]]) },
    history,
    sync: async () => ({ status: "ok", live: true, snapshot }),
    name: async () => "Sam",
    row: async () => ({ snapshot: { mode: "auto_dj", track: AUTO, voiceLive: false }, updatedAtUtcMs: 500 }),
    holdMs: async () => 8_000,
    now: () => now,
  } as unknown as DeskAirDeps;
  return { history, air: makeDeskAir(deps) };
}

const change = (before: StudioSnapshot, after: StudioSnapshot) => ({ channelId: "default", userId: "u", before, after });

describe("what the desk puts on air", () => {
  it("lists a track once, when it starts being heard", async () => {
    const t = setup();
    await t.air.changed(change(desk(load), desk(load, play)));
    expect(t.history.heard).toHaveBeenCalledWith("default", { startedAtUtcMs: 2_000, trackId: "a", title: "Desk song", artist: "Someone", durationMs: 60_000, isJingle: false, djName: "Sam" });
    await t.air.changed(change(desk(load, play), desk(load, play, fader)));
    expect(t.history.heard).toHaveBeenCalledTimes(1);
  });

  it("does not name a track that Jingle Mode hides", async () => {
    const t = setup(10_000, desk(load, play), true);
    await t.air.changed(change(desk(load), desk(load, play)));
    expect(t.history.heard).toHaveBeenCalledWith("default", expect.objectContaining({ isJingle: true }));
    expect((await t.air.nowPlaying("default"))?.snapshot.track).toBeNull();
  });

  it("forgets the Auto-DJ songs of the time the desk was heard", async () => {
    const t = setup();
    await t.air.changed(change(desk(load, play), desk(load, play, pause)));
    expect(t.history.dropUnheard).toHaveBeenCalledWith("default", 2_000, 50_000);
  });

  it("names the desk track while a deck is heard", async () => {
    expect(await setup().air.nowPlaying("default")).toEqual({
      snapshot: { mode: "live", voiceLive: false, track: { title: "Desk song", artist: "Someone", album: "", durationMs: 60_000, startedAtUtcMs: 2_000, coverUrl: "/cover.png" } },
      updatedAtUtcMs: 2_000,
    });
  });

  it("names the row's track, still live, once Auto-DJ is back: the deck stopped or ran out", async () => {
    const back = { snapshot: { mode: "live", track: AUTO, voiceLive: false }, updatedAtUtcMs: 500 };
    expect(await setup(60_000, desk(load, play, pause)).air.nowPlaying("default")).toEqual(back);
    expect(await setup(80_000).air.nowPlaying("default")).toEqual(back);
  });

  it("says a voice show over Auto-DJ is live", async () => {
    expect((await setup(10_000, desk()).air.nowPlaying("default"))?.snapshot).toEqual({ mode: "live", track: AUTO, voiceLive: false });
  });

  it("settles the history while a long track plays, with no command to do it", async () => {
    const t = setup(40_000);
    await t.air.settle("default");
    expect(t.history.dropUnheard).toHaveBeenCalledWith("default", 2_000, 40_000);
  });

  it("names nothing in the dead-air time after the desk falls silent", async () => {
    expect((await setup(55_000, desk(load, play, pause)).air.nowPlaying("default"))?.snapshot.track).toBeNull();
  });

  it("clears nothing heard after a track ran out, even once something else was pressed", async () => {
    const pressed = desk(load, play, [80_000, { type: "deck.pfl", payload: { deckId: "A", enabled: true } }]);
    const t = setup(120_000, pressed);
    await t.air.settle("default");
    // The track was over at 62 s: the dead-air time after it, and nothing later.
    expect(t.history.dropUnheard).toHaveBeenCalledWith("default", 2_000, 70_000);
  });
});
