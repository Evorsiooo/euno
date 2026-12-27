import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Requests that need a sign-in go through `sessionFetch`, or an ended session shows as "could not load". */
const WITHOUT_SIGN_IN = [
  // The one place with the time limit; everything else either uses it or sets its own limit.
  "app/entities/session/timedFetch.ts",
  "app/entities/station/station.ts",
  "app/features/auth/model/authRequest.ts",
  "app/features/embed-player/model/useEmbed.ts",
  "app/features/embed-player/model/useNextShow.ts",
  "app/features/home/model/useVisibleRead.ts",
  // Public audio files; the caller sets the time limit.
  "app/features/player/model/fetchHead.ts",
  "app/features/studio/model/waveform.ts",
  "app/features/studio/model/studioSettings.ts",
  "app/features/replays/model/replayData.ts",
  "app/features/replays/model/replayPlayer.ts",
  "app/features/studio/model/voiceRecording.ts",
];

const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)]));

describe("requests from the screens", () => {
  it("use plain fetch only where no sign-in is needed", () => {
    const plain = filesUnder("app").filter((file) => /\.tsx?$/.test(file) && /(^|[^.\w])fetch\(/m.test(readFileSync(file, "utf8")));
    expect(plain.filter((file) => !WITHOUT_SIGN_IN.includes(file.replaceAll("\\", "/")))).toEqual([]);
  });
});
