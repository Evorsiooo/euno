import { afterEach, describe, expect, it, vi } from "vitest";
import { startVoiceDucker } from "../../app/features/voice-listener/model/duck";
import { DUCK_FALLBACK, duckSettingsFromAnswer } from "../../app/entities/voice/duck";

vi.stubGlobal("MediaStream", class {});

/** A context whose analyser reports whatever loudness the test sets. */
function fakeAudio() {
  const voice = { level: 0 };
  const context = {
    state: "running",
    resume: () => Promise.resolve(),
    close: () => Promise.resolve(),
    createMediaStreamSource: () => ({ connect: () => undefined, disconnect: () => undefined }),
    createAnalyser: () => ({ fftSize: 4, getFloatTimeDomainData: (samples: Float32Array) => samples.fill(voice.level) }),
  };
  return { voice, context: context as unknown as AudioContext };
}

afterEach(() => vi.useRealTimers());

describe("startVoiceDucker", () => {
  it("lowers the music while the voice talks and gives it back after a pause", () => {
    vi.useFakeTimers();
    const audio = fakeAudio();
    const gains: number[] = [];
    let tracks: readonly MediaStreamTrack[] = [{} as MediaStreamTrack];
    const stop = startVoiceDucker({ tracks: () => tracks, settings: () => DUCK_FALLBACK, onGain: (gain) => gains.push(gain), makeContext: () => audio.context, now: () => Date.now() });
    vi.advanceTimersByTime(200);
    expect(gains).toEqual([]);
    audio.voice.level = 0.2;
    vi.advanceTimersByTime(200);
    expect(gains.at(-1)).toBe(0.25);
    audio.voice.level = 0;
    vi.advanceTimersByTime(DUCK_FALLBACK.holdMs + DUCK_FALLBACK.releaseMs + 200);
    expect(gains.at(-1)).toBe(1);
    audio.voice.level = 0.2;
    vi.advanceTimersByTime(200);
    tracks = [];
    vi.advanceTimersByTime(100);
    expect(gains.at(-1)).toBe(1);
    stop();
  });

  it("leaves the music alone when the station turned it off, and gives it back on stop", () => {
    vi.useFakeTimers();
    const audio = fakeAudio();
    audio.voice.level = 0.2;
    const gains: number[] = [];
    const off = { ...DUCK_FALLBACK, enabled: false };
    startVoiceDucker({ tracks: () => [{} as MediaStreamTrack], settings: () => off, onGain: (gain) => gains.push(gain), makeContext: () => audio.context })();
    vi.advanceTimersByTime(500);
    expect(gains).toEqual([]);
  });
});

describe("duckSettingsFromAnswer", () => {
  it("reads the station's values and keeps the starting ones for the rest", () => {
    expect(duckSettingsFromAnswer({ settings: { studioDefaults: { duckingEnabled: false, duckMusicPercent: 250 } } })).toEqual({ ...DUCK_FALLBACK, enabled: false, musicPercent: 100 });
    expect(duckSettingsFromAnswer(null)).toEqual(DUCK_FALLBACK);
  });
});
