import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createVoiceRecording } from "../../app/features/studio/model/voiceRecording";

class FakeRecorder {
  static made: FakeRecorder[] = [];
  state: "inactive" | "recording" = "inactive";
  mimeType = "audio/webm;codecs=opus";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor() {
    FakeRecorder.made.push(this);
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["sound"], { type: this.mimeType }) });
    this.onstop?.();
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeRecorder.made = [];
});
afterEach(() => vi.useRealTimers());

function build(answers: { replayId?: string | null; uploadFails?: number } = {}) {
  let fails = answers.uploadFails ?? 0;
  const sent: { path: string; body: unknown }[] = [];
  const puts: { url: string; type: string }[] = [];
  const recording = createVoiceRecording({
    channelId: "default",
    send: (_method, path, body) => {
      sent.push({ path, body });
      if (path.startsWith("/api/studio/replays/voice?")) return Promise.resolve({ status: 200, body: { replayId: answers.replayId === undefined ? "r1" : answers.replayId, segmentSeconds: 60, bitsPerSecond: 64_000 } });
      return Promise.resolve({ status: 200, body: { uploadId: "u1", uploadUrl: "https://files.example/put", contentType: "audio/webm" } });
    },
    put: (url, _data, type) => {
      puts.push({ url, type });
      return Promise.resolve(fails-- <= 0);
    },
    recorder: () => new FakeRecorder() as unknown as MediaRecorder,
    now: () => Date.now(),
    wait: () => Promise.resolve(),
  });
  const paths = () => sent.map((call) => call.path.split("?")[0]!.replace("/api/studio/replays/voice", ""));
  return { recording, sent, puts, paths };
}

const track = {} as MediaStreamTrack;
const settle = () => vi.advanceTimersByTimeAsync(0);

describe("recording the DJ's voice", () => {
  it("sends one file per stretch of the show, and the last one when it stops", async () => {
    const t = build();
    await t.recording.start(track);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeRecorder.made.map((made) => made.state)).toEqual(["inactive", "recording"]);
    await vi.advanceTimersByTimeAsync(5_000);
    t.recording.stop();
    await settle();
    expect(t.paths()).toEqual(["", "/upload", "/finish", "/upload", "/finish"]);
    expect(t.sent[1]!.body).toMatchObject({ replayId: "r1", bytes: 5, contentType: "audio/webm" });
    expect(t.sent[4]!.body).toMatchObject({ uploadId: "u1", durationMs: 5_000, agoMs: 5_000 });
    expect(FakeRecorder.made).toHaveLength(2);
  });

  it("records nothing when the station does not record", async () => {
    const t = build({ replayId: null });
    await t.recording.start(track);
    expect(FakeRecorder.made).toHaveLength(0);
  });

  it("tries a file that did not send again, with a new link", async () => {
    const t = build({ uploadFails: 1 });
    await t.recording.start(track);
    t.recording.stop();
    await settle();
    expect(t.paths()).toEqual(["", "/upload", "/upload", "/finish"]);
    expect(t.puts).toHaveLength(2);
  });
});
