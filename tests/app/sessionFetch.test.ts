import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Requests that need a sign-in go through `sessionFetch`, or an ended session shows as "could not load". */
const WITHOUT_SIGN_IN = [
  "app/entities/session/sessionFetch.ts",
  "app/entities/session/rules.ts",
  "app/entities/station/station.ts",
  // `timedFetch`, for the requests that need no sign-in.
  "app/entities/station/stationFetch.ts",
  "app/entities/picture/picture.ts",
  "app/features/account/model/sessionStore.ts",
  "app/features/auth/model/authRequest.ts",
  "app/features/auth/model/useExternalSignIn.ts",
  "app/features/embed-player/model/useEmbed.ts",
  "app/features/embed-player/model/useNextShow.ts",
  "app/features/home/model/useVisibleRead.ts",
  "app/features/player/model/showFollow.ts",
  "app/features/player/model/station.ts",
  "app/features/studio/model/studioSettings.ts",
  // Jingle files come from storage, which takes no sign-in.
  "app/features/studio/model/usePads.ts",
  "app/features/replays/model/replayData.ts",
  "app/features/replays/model/replayPlayer.ts",
  "app/features/studio/model/voiceRecording.ts",
  "app/features/voice-listener/model/useListenerVoice.ts",
];

const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)]));

describe("requests from the screens", () => {
  it("use plain fetch only where no sign-in is needed", () => {
    const plain = filesUnder("app").filter((file) => /\.tsx?$/.test(file) && /(^|[^.\w])fetch\(/m.test(readFileSync(file, "utf8")));
    expect(plain.filter((file) => !WITHOUT_SIGN_IN.includes(file.replaceAll("\\", "/")))).toEqual([]);
  });
});
