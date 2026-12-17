import { describe, expect, it } from "vitest";
import { attachMediaSession, setMusicAudioSession, type MediaNavigator } from "../../app/features/player/model/mediaSession";
import { PLAYER_FALLBACK, playerSettingsFromAnswer } from "../../app/features/player/model/playerSettings";

describe("playerSettingsFromAnswer", () => {
  it("keeps the fallback for an empty or wrong answer", () => {
    expect(playerSettingsFromAnswer(null)).toEqual({ ...PLAYER_FALLBACK, machine: {} });
    expect(playerSettingsFromAnswer({ settings: { player: { idlePromptAfterMs: "soon", deckPreRollMs: -5 } } }).deckPreRollMs).toBe(PLAYER_FALLBACK.deckPreRollMs);
  });
  it("reads the station's values", () => {
    const got = playerSettingsFromAnswer({
      settings: {
        playback: { stallThresholdMs: 1234, junk: 1, reconnectJitterRatio: 0.1 },
        player: { idlePromptEnabled: true, idlePromptAfterMs: 60_000, autoPauseAfterPromptMs: 20_000, deckPreRollMs: 100 },
        station: { requestTimeoutSeconds: 9 },
      },
    });
    expect(got.machine).toEqual({ stallThresholdMs: 1234, reconnectJitterRatio: 0.1 });
    expect(got.afk).toEqual({ enabled: true, idlePromptAfterMs: 60_000, autoPauseAfterPromptMs: 20_000 });
    expect(got.deckPreRollMs).toBe(100);
    expect(got.requestTimeoutSeconds).toBe(9);
  });
  it("the idle prompt is on only for a real true", () => {
    expect(playerSettingsFromAnswer({ settings: { player: { idlePromptEnabled: "yes" } } }).afk.enabled).toBe(false);
  });
});

describe("media session", () => {
  function fakeNav() {
    const handlers = new Map<string, (() => void) | null>();
    const session = { metadata: undefined as unknown, playbackState: "none" as "none" | "paused" | "playing", setActionHandler: (a: string, h: (() => void) | null) => void handlers.set(a, h) };
    return { nav: { mediaSession: session } as MediaNavigator, session, handlers };
  }
  it("offers only play and pause and clears seek and skip", () => {
    const { nav, handlers } = fakeNav();
    let plays = 0;
    attachMediaSession(nav, (m) => m, { play: () => void (plays += 1), pause: () => undefined });
    handlers.get("play")?.();
    expect(plays).toBe(1);
    for (const a of ["seekbackward", "seekforward", "seekto", "previoustrack", "nexttrack"]) expect(handlers.get(a)).toBeNull();
  });
  it("shows the track and the state, and detaches", () => {
    const { nav, session } = fakeNav();
    const m = attachMediaSession(nav, (x) => x, { play: () => undefined, pause: () => undefined });
    m.show({ title: "T", artist: "A", album: "B", artworkUrl: "https://x/c.png" });
    expect(session.metadata).toMatchObject({ title: "T", artwork: [{ src: "https://x/c.png" }] });
    m.setPlaying(true);
    expect(session.playbackState).toBe("playing");
    m.detach();
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe("none");
  });
  it("does nothing where the browser has no media session", () => {
    const m = attachMediaSession({}, (x) => x, { play: () => undefined, pause: () => undefined });
    expect(() => { m.show(null); m.setPlaying(true); m.detach(); }).not.toThrow();
  });
  it("sets the audio session to playback only where it exists", () => {
    const nav = { audioSession: { type: "auto" } };
    setMusicAudioSession(nav);
    expect(nav.audioSession.type).toBe("playback");
    expect(() => setMusicAudioSession({})).not.toThrow();
  });
});
